#!/usr/bin/env node
require("dotenv").config({ quiet: true });
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");
const TelegramBot = require("node-telegram-bot-api");

const defaultConfigPath = process.env.TELEGRAM_HOOK_CONFIG || path.join(os.homedir(),".telegram-hook", "config.json");

function printHelp() {
  console.log(`Usage:
  telegram-hook init [-t <bot_token>] [--config <path>]
  telegram-hook -m <message> [--config <path>] [--chat-id <chat_id>] [-t <bot_token>]
  telegram-hook --stdin [--config <path>] [--chat-id <chat_id>] [-t <bot_token>]

Commands:
  init                 Pair this utility with a Telegram chat.

Options:
  -m, --message        Message to send. Use "-" to read from stdin.
  --stdin             Read Claude hook JSON from stdin and send last_assistant_message.
  -t, --token          Telegram bot token. Falls back to config or TELEGRAM_BOT_TOKEN.
  --chat-id           Telegram chat id. Falls back to config.
  --config            Config file path. Defaults to ./config.json beside this executable.
  --markdown          Send using Telegram Markdown parse mode. This is the default.
  --markdown-v2       Send using Telegram MarkdownV2 parse mode.
  --html              Send using Telegram HTML parse mode.
  --plain             Send without a parse mode.
  -h, --help          Show this help.

Examples:
  telegram-hook init -t 123456:ABCDEF
  telegram-hook -m "*Build finished*\\nStatus: \`ok\`"
  telegram-hook --stdin < claude-hook-payload.json
`);
}

function parseArgs(argv) {
  const args = {
    command: null,
    configPath: defaultConfigPath,
    parseMode: "Markdown",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (index === 0 && !arg.startsWith("-")) {
      args.command = arg;
      continue;
    }

    switch (arg) {
      case "-h":
      case "--help":
        args.help = true;
        break;
      case "-m":
      case "--message":
        args.message = requireValue(argv, index, arg);
        index += 1;
        break;
      case "--stdin":
        args.stdin = true;
        break;
      case "-t":
      case "--token":
        args.token = requireValue(argv, index, arg);
        index += 1;
        break;
      case "--chat-id":
        args.chatId = requireValue(argv, index, arg);
        index += 1;
        break;
      case "--config":
        args.configPath = path.resolve(requireValue(argv, index, arg));
        index += 1;
        break;
      case "--markdown":
        args.parseMode = "Markdown";
        break;
      case "--markdown-v2":
        args.parseMode = "MarkdownV2";
        break;
      case "--html":
        args.parseMode = "HTML";
        break;
      case "--plain":
        args.parseMode = null;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

function requireValue(argv, index, name) {
  const value = argv[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`${name} requires a value.`);
  }

  return value;
}

function readConfig(configPath) {
  if (!fs.existsSync(configPath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new Error(`Could not read ${configPath}: ${error.message}`);
  }
}

function writeConfig(configPath, config) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(configPath, 0o600);
  } catch (_) {
    // Some filesystems do not support chmod; the config is still usable.
  }
}

function question(prompt) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data.trimEnd()));
    process.stdin.on("error", reject);
  });
}

function createBot(token) {
  return new TelegramBot(token, { polling: false });
}

async function init(args) {
  const existingConfig = readConfig(args.configPath);
  const token =
    args.token ||
    process.env.TELEGRAM_BOT_TOKEN ||
    existingConfig.botToken ||
    (await question("Telegram bot token: "));

  if (!token) {
    throw new Error("A Telegram bot token is required.");
  }

  const bot = createBot(token);
  const me = await bot.getMe();

  console.log(`Connected to @${me.username}.`);
  console.log("Send any message to this bot in Telegram now. Waiting for pairing...");

  const offset = await getNextUpdateOffset(bot);
  const update = await waitForMessageUpdate(bot, offset);
  const chat = update.message.chat;
  const chatTitle = chat.title || chat.username || [chat.first_name, chat.last_name].filter(Boolean).join(" ");

  const config = {
    botToken: token,
    chatId: chat.id,
    chatTitle: chatTitle || String(chat.id),
    botUsername: me.username,
    pairedAt: new Date().toISOString(),
  };

  writeConfig(args.configPath, config);

  await bot.sendMessage(chat.id, "Telegram hook paired successfully.", { parse_mode: "Markdown" });
  console.log(`Paired chat ${chat.id} and saved ${args.configPath}.`);
}

async function getNextUpdateOffset(bot) {
  const updates = await bot.getUpdates({ timeout: 0, limit: 100, allowed_updates: ["message"] });
  if (!updates.length) {
    return 0;
  }

  return updates[updates.length - 1].update_id + 1;
}

async function waitForMessageUpdate(bot, initialOffset) {
  let offset = initialOffset;
  const expiresAt = Date.now() + 120000;

  while (Date.now() < expiresAt) {
    const updates = await bot.getUpdates({ timeout: 20, offset, allowed_updates: ["message"] });

    for (const update of updates) {
      offset = update.update_id + 1;
      if (update.message && update.message.chat) {
        return update;
      }
    }
  }

  throw new Error("Timed out waiting for a Telegram message. Run init again and send a message to the bot.");
}

async function sendMessage(args) {
  const config = readConfig(args.configPath);
  const token = args.token || process.env.TELEGRAM_BOT_TOKEN || config.botToken;
  const chatId = args.chatId || config.chatId;
  const message = await resolveMessage(args);

  if (!token) {
    throw new Error(`Telegram bot token missing. Run "telegram-hook init" or set TELEGRAM_BOT_TOKEN.`);
  }

  if (!chatId) {
    throw new Error(`Telegram chat id missing. Run "telegram-hook init" first.`);
  }

  if (!message) {
    throw new Error("Message missing. Pass one with -m, --message, or --stdin.");
  }

  const bot = createBot(token);
  const options = args.parseMode ? { parse_mode: args.parseMode } : {};

  for (const part of splitTelegramMessage(message)) {
    await bot.sendMessage(chatId, part, options);
  }
}

async function resolveMessage(args) {
  if (args.stdin) {
    const input = await readStdin();
    return extractLastAssistantMessage(input);
  }

  if (args.message === "-") {
    return readStdin();
  }

  return args.message;
}

function extractLastAssistantMessage(input) {
  if (!input.trim()) {
    throw new Error("--stdin expected Claude hook JSON, but stdin was empty.");
  }

  let payload;
  try {
    payload = JSON.parse(input);
  } catch (error) {
    throw new Error(`--stdin expected valid JSON: ${error.message}`);
  }

  const message = payload.last_assistant_message;
  if (typeof message === "string") {
    return message.trim();
  }

  if (message && typeof message === "object") {
    return extractTextFromMessageObject(message).trim();
  }

  throw new Error('--stdin JSON must include a "last_assistant_message" string.');
}

function extractTextFromMessageObject(message) {
  if (typeof message.content === "string") {
    return message.content;
  }

  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }

        if (part && typeof part.text === "string") {
          return part.text;
        }

        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  return JSON.stringify(message, null, 2);
}

function splitTelegramMessage(message) {
  const maxLength = 4096;
  if (message.length <= maxLength) {
    return [message];
  }

  const parts = [];
  let remaining = message;

  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf("\n", maxLength);
    if (splitAt < maxLength * 0.6) {
      splitAt = maxLength;
    }

    parts.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).replace(/^\n/, "");
  }

  if (remaining) {
    parts.push(remaining);
  }

  return parts;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  if (args.command === "init") {
    await init(args);
    return;
  }

  await sendMessage(args);
}

main().catch((error) => {
  console.error(`telegram-hook: ${error.message}`);
  process.exitCode = 1;
});
