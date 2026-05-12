# telegram-hook

Small Telegram sender CLI for Claude hooks, shell scripts, and local automation.

`telegram-hook` pairs once with a Telegram chat, stores the `chat_id` in a local `config.json`, and then sends messages from the command line with Markdown formatting enabled by default.

## Requirements

- Node.js installed for local development.
- A Telegram bot token from [BotFather](https://t.me/BotFather).
- A Telegram chat where you can send a message to the bot.

## Install

From this project directory:

```sh
npm install
```

Run the CLI through Node while developing:

```sh
npm run start -- --help
```

Or build standalone executables:

```sh
npm run build
```

The built executables are written to `dist/`.

## Setup

First, create a Telegram bot:

1. Open [BotFather](https://t.me/BotFather) in Telegram.
2. Run `/newbot`.
3. Follow the prompts.
4. Copy the bot token.

Then pair this utility with a Telegram chat:

```sh
npm run start -- init -t "123456:ABCDEF"
```

After the command starts waiting, send any message to your bot in Telegram. The utility reads that message, extracts the chat id, sends a confirmation message, and stores the pairing in `config.json`.

The saved config looks like this:

```json
{
  "botToken": "123456:ABCDEF",
  "chatId": 123456789,
  "chatTitle": "Your Name",
  "botUsername": "your_bot",
  "pairedAt": "2026-05-12T18:00:00.000Z"
}
```

By default, `config.json` is stored in home directory ~/.telegram-hook/config.json

You can choose a different config path:

```sh
npm run start -- init -t "123456:ABCDEF" --config "/path/to/config.json"
```

## Send A Message

```sh
npm run start -- -m "*Build finished*"
```

Messages use Telegram Markdown by default, so formatting like `*bold*`, `_italic_`, and `` `code` `` works.

You can send multiple lines:

```sh
npm run start -- -m "*Claude hook finished*
Status: `ok`
Branch: main"
```

You can also read the message from stdin:

```sh
printf '*Claude hook complete*' | npm run start -- -m -
```

Use a different parse mode when needed:

```sh
npm run start -- -m "<b>Build finished</b>" --html
npm run start -- -m "*Build finished*" --markdown-v2
npm run start -- -m "Build finished" --plain
```

## Using The Executable

After building, run the binary directly:

```sh
./dist/telegram-hook-macos-arm64 init -t "123456:ABCDEF"
./dist/telegram-hook-macos-arm64 -m "*Build finished*"
```

If macOS blocks the binary because it was locally built, allow it from System Settings or remove the quarantine attribute:

```sh
xattr -d com.apple.quarantine ./dist/telegram-hook-macos-arm64
```

## Claude Hook Example

Use the built executable from a Claude hook command:

```sh
/path/to/telegram-hook -m "*Claude hook finished*"
```

If the hook runs from a different working directory, pass the config path explicitly:

```sh
/path/to/telegram-hook --config "/path/to/config.json" -m "*Claude hook finished*"
```

You can include shell variables in the message:

```sh
/path/to/telegram-hook --config "/path/to/config.json" -m "*Claude hook finished*
Project: `telegram-hook`
Status: ${status:-done}"
```

For Claude hooks that pass a JSON payload on stdin, use `--stdin`. In this mode, `-m` is not required. The utility parses stdin as JSON, reads `last_assistant_message`, and sends that value to Telegram:

```sh
/path/to/telegram-hook --config "/path/to/config.json" --stdin
```

You can test the same behavior locally:

```sh
printf '{"last_assistant_message":"*Claude finished*\\nResult: `ok`"}' | npm run start -- --stdin
```

## CLI Reference

```text
telegram-hook init [-t <bot_token>] [--config <path>]
telegram-hook -m <message> [--config <path>] [--chat-id <chat_id>] [-t <bot_token>]
telegram-hook --stdin [--config <path>] [--chat-id <chat_id>] [-t <bot_token>]
```

Options:

- `init`: pairs the utility with a Telegram chat and writes `config.json`.
- `-m, --message`: message text to send. Use `-m -` to read from stdin.
- `--stdin`: read Claude hook JSON from stdin and send `last_assistant_message`. This does not require `-m`.
- `-t, --token`: Telegram bot token. Falls back to `TELEGRAM_BOT_TOKEN` or `config.json`.
- `--chat-id`: Telegram chat id. Falls back to `config.json`.
- `--config`: path to the config file. Defaults to `config.json` beside the script or executable.
- `--markdown`: send with Telegram Markdown parse mode. This is the default.
- `--markdown-v2`: send with Telegram MarkdownV2 parse mode.
- `--html`: send with Telegram HTML parse mode.
- `--plain`: send without a parse mode.
- `-h, --help`: show CLI help.

## Environment Variables

`TELEGRAM_BOT_TOKEN` can provide the bot token without storing it in `config.json`:

```sh
TELEGRAM_BOT_TOKEN="123456:ABCDEF" npm run start -- init
```

`TELEGRAM_HOOK_CONFIG` can change the default config path:

```sh
TELEGRAM_HOOK_CONFIG="/path/to/config.json" npm run start -- -m "*Done*"
```

## Markdown Notes

Telegram Markdown is not the same as GitHub Markdown. If a message fails to send with a parsing error, either escape the special characters, switch to `--plain`, or use `--html`.

Examples:

```sh
npm run start -- -m "*Success*
Command: `npm test`
Result: passed"
```

```sh
npm run start -- --html -m "<b>Success</b>
<code>npm test</code>
passed"
```

Long messages are automatically split into Telegram-sized chunks.

## Troubleshooting

`A Telegram bot token is required.`

Pass `-t <bot_token>`, set `TELEGRAM_BOT_TOKEN`, or run `init` after saving a token in `config.json`.

`Telegram chat id missing.`

Run `telegram-hook init` and send a message to the bot while it is waiting.

`Timed out waiting for a Telegram message.`

Run `init` again and send a fresh message to the bot within two minutes. If pairing with a group, add the bot to the group and send a message in that group.

`ETELEGRAM: 400 Bad Request: can't parse entities`

The message contains Markdown that Telegram cannot parse. Use `--plain`, `--html`, or escape Markdown characters.

## Security

`config.json` contains your bot token and chat id. Keep it local and do not commit it. The project `.gitignore` excludes `config.json`, `dist/`, and `node_modules/`.
