# Claude Speech MCP Server

A Model Context Protocol (MCP) server that provides Microsoft Azure Text-to-Speech (TTS) and Speech-to-Text (STT) capabilities for Claude Code and other MCP-compatible clients.

## Features

- **Text-to-Speech (TTS)**: Convert text to natural-sounding speech using Azure's neural voices
- **Speech-to-Text (STT)**: Transcribe audio files to text with high accuracy
- **Real-time Microphone Recognition**: Record and transcribe speech directly from your microphone in real-time
- **Continuous Recognition**: Support for longer recordings with multiple phrases
- **Voice Discovery**: List and explore available voices with filtering by locale
- **Multi-language Support**: Support for dozens of languages and locales
- **Neural Voices**: Access to high-quality neural voice models

## Prerequisites

- Node.js 18.0.0 or higher
- An Azure account with Speech Services enabled
- Azure Speech Service subscription key and region
- For microphone recording:
  - **Linux**: ALSA tools (`sudo apt-get install alsa-utils` on Debian/Ubuntu)
  - **macOS/Windows**: SoX audio library
    - macOS: `brew install sox`
    - Windows: Download from [SoX SourceForge](https://sourceforge.net/projects/sox/)
  - A working microphone connected to your system

### Getting Azure Credentials

1. Go to the [Azure Portal](https://portal.azure.com/)
2. Create a new "Speech Services" resource (or use an existing one)
3. Navigate to "Keys and Endpoint" section
4. Copy one of the keys and the region

## Installation

1. Clone this repository:
```bash
git clone https://github.com/Xiliath/claude-speech.git
cd claude-speech
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
cp .env.example .env
# Edit .env and add your Azure credentials
```

4. Build the project:
```bash
npm run build
```

## Configuration

Create a `.env` file in the root directory with your Azure credentials:

```env
AZURE_SPEECH_KEY=your_subscription_key_here
AZURE_SPEECH_REGION=your_region_here
```

## Usage with Claude Code

Add this server to your Claude Code MCP settings. Edit your Claude Code configuration file:

**For macOS/Linux**: `~/.config/claude-code/mcp_settings.json`
**For Windows**: `%APPDATA%\claude-code\mcp_settings.json`

Add the server configuration:

```json
{
  "mcpServers": {
    "claude-speech": {
      "command": "node",
      "args": ["/absolute/path/to/claude-speech/dist/index.js"],
      "env": {
        "AZURE_SPEECH_KEY": "your_subscription_key_here",
        "AZURE_SPEECH_REGION": "your_region_here"
      }
    }
  }
}
```

After adding the configuration, restart Claude Code to activate the server.

## Available Tools

### 1. text_to_speech

Convert text to speech and save as an audio file.

**Parameters:**
- `text` (required): The text to convert to speech
- `outputFile` (optional): Output file path (defaults to timestamped file)
- `voice` (optional): Voice name (e.g., 'en-US-JennyNeural'). Default: 'en-US-JennyNeural'
- `language` (optional): Language code (e.g., 'en-US'). Default: 'en-US'

**Example:**
```
Convert "Hello, how are you today?" to speech using the British English voice
```

### 2. speech_to_text

Transcribe speech from an audio file.

**Parameters:**
- `audioFile` (required): Path to the audio file (WAV format recommended)
- `language` (optional): Language code (e.g., 'en-US'). Default: 'en-US'

**Example:**
```
Transcribe the audio file at ./recording.wav
```

### 3. recognize_from_microphone

Record audio from your system microphone and transcribe it in real-time.

**Parameters:**
- `duration` (optional): Recording duration in seconds (1-60). Default: 10 seconds
- `language` (optional): Language code (e.g., 'en-US'). Default: 'en-US'
- `continuous` (optional): Enable continuous recognition for multiple phrases. Default: false

**Examples:**
```
Record from my microphone for 5 seconds and transcribe what I say

Listen to my microphone for 30 seconds using continuous recognition

Transcribe from microphone in Spanish for 15 seconds
```

**Notes:**
- Single-phrase mode (`continuous: false`): Recognizes one phrase and stops
- Continuous mode (`continuous: true`): Recognizes all speech during the recording duration
- Requires ALSA (Linux) or SoX (macOS/Windows) to be installed
- Make sure your microphone is properly connected and configured

### 4. list_voices

List all available voices, optionally filtered by locale.

**Parameters:**
- `locale` (optional): Filter by locale (e.g., 'en-US', 'es-ES')

**Example:**
```
Show me all available Spanish voices
```

## Supported Languages

The service supports 100+ languages and locales including:

- English (US, UK, Australia, Canada, India, etc.)
- Spanish (Spain, Mexico, Argentina, etc.)
- French (France, Canada, etc.)
- German, Italian, Portuguese, Dutch
- Chinese (Mandarin, Cantonese)
- Japanese, Korean
- Arabic, Hebrew
- And many more...

Use the `list_voices` tool to see all available options.

## Development

### Build
```bash
npm run build
```

### Development Mode (watch)
```bash
npm run dev
```

### Run
```bash
npm start
```

## Project Structure

```
claude-speech/
├── src/
│   └── index.ts          # Main MCP server implementation
├── dist/                 # Compiled JavaScript (generated)
├── .env.example          # Environment variable template
├── .gitignore           # Git ignore rules
├── package.json         # Project dependencies and scripts
├── tsconfig.json        # TypeScript configuration
└── README.md           # This file
```

## Troubleshooting

### "AZURE_SPEECH_KEY and AZURE_SPEECH_REGION environment variables must be set"

Make sure you've set the environment variables either in your `.env` file or in the MCP settings configuration.

### "Audio file not found"

Ensure the audio file path is correct and the file exists. Use absolute paths for best results.

### "Speech synthesis failed" or "Speech recognition failed"

- Verify your Azure credentials are correct
- Check that your Azure subscription is active
- Ensure you have sufficient quota/credits
- Verify your region is correct (e.g., 'eastus', 'westeurope')

### Audio Format Issues

For best results with speech-to-text:
- Use WAV format
- 16-bit PCM encoding
- 16 kHz or 8 kHz sample rate
- Mono channel

### Microphone Recognition Issues

**"Microphone error" or recording fails:**
- **Linux**: Ensure ALSA tools are installed (`sudo apt-get install alsa-utils`)
- **macOS**: Install SoX via Homebrew (`brew install sox`)
- **Windows**: Download and install SoX from SourceForge
- Verify your microphone is connected and working
- Check system audio permissions
- Test your microphone with other applications first

**"No speech could be recognized from the microphone":**
- Speak clearly and close to the microphone
- Check your microphone volume/sensitivity settings
- Reduce background noise
- Try increasing the `duration` parameter
- Use `continuous: true` for longer recordings

**Recording quality issues:**
- Ensure your microphone is properly configured at 16kHz sample rate
- Check for background noise and echo
- Use a quality microphone for best results
- Position microphone 6-12 inches from your mouth

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Resources

- [Model Context Protocol Documentation](https://modelcontextprotocol.io/)
- [Azure Speech Service Documentation](https://learn.microsoft.com/azure/ai-services/speech-service/)
- [Azure Speech SDK for JavaScript](https://github.com/microsoft/cognitive-services-speech-sdk-js)
