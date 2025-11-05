#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import * as sdk from "microsoft-cognitiveservices-speech-sdk";
import { z } from "zod";
import { promises as fs } from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

// Get environment variables
const AZURE_SPEECH_KEY = process.env.AZURE_SPEECH_KEY;
const AZURE_SPEECH_REGION = process.env.AZURE_SPEECH_REGION;

if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
  console.error(
    "Error: AZURE_SPEECH_KEY and AZURE_SPEECH_REGION environment variables must be set"
  );
  process.exit(1);
}

// Tool schemas
const textToSpeechSchema = z.object({
  text: z.string().describe("The text to convert to speech"),
  outputFile: z
    .string()
    .optional()
    .describe(
      "Optional output file path (relative or absolute). If not provided, will use a temporary file."
    ),
  voice: z
    .string()
    .optional()
    .describe(
      "Optional voice name (e.g., 'en-US-JennyNeural', 'en-GB-SoniaNeural'). Defaults to 'en-US-JennyNeural'."
    ),
  language: z
    .string()
    .optional()
    .describe(
      "Optional language code (e.g., 'en-US', 'es-ES'). Defaults to 'en-US'."
    ),
});

const speechToTextSchema = z.object({
  audioFile: z
    .string()
    .describe("Path to the audio file to transcribe (WAV format recommended)"),
  language: z
    .string()
    .optional()
    .describe(
      "Optional language code (e.g., 'en-US', 'es-ES'). Defaults to 'en-US'."
    ),
});

const listVoicesSchema = z.object({
  locale: z
    .string()
    .optional()
    .describe(
      "Optional locale to filter voices (e.g., 'en-US', 'es-ES'). If not provided, lists all available voices."
    ),
});

// Create MCP server
const server = new Server(
  {
    name: "claude-speech-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Text-to-Speech tool
async function textToSpeech(
  text: string,
  outputFile?: string,
  voice?: string,
  language?: string
): Promise<string> {
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    AZURE_SPEECH_KEY!,
    AZURE_SPEECH_REGION!
  );

  // Set voice and language
  const voiceName = voice || "en-US-JennyNeural";
  const lang = language || "en-US";

  speechConfig.speechSynthesisVoiceName = voiceName;
  speechConfig.speechSynthesisLanguage = lang;

  // Determine output file path
  const timestamp = Date.now();
  const defaultFileName = `speech_output_${timestamp}.wav`;
  const finalOutputPath = outputFile
    ? path.resolve(outputFile)
    : path.resolve(defaultFileName);

  // Configure audio output
  const audioConfig = sdk.AudioConfig.fromAudioFileOutput(finalOutputPath);
  const synthesizer = new sdk.SpeechSynthesizer(speechConfig, audioConfig);

  return new Promise((resolve, reject) => {
    synthesizer.speakTextAsync(
      text,
      (result) => {
        if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
          synthesizer.close();
          resolve(
            `Speech synthesized successfully. Audio saved to: ${finalOutputPath}`
          );
        } else {
          synthesizer.close();
          reject(
            new Error(
              `Speech synthesis failed: ${result.errorDetails}`
            )
          );
        }
      },
      (error) => {
        synthesizer.close();
        reject(new Error(`Speech synthesis error: ${error}`));
      }
    );
  });
}

// Speech-to-Text tool
async function speechToText(
  audioFile: string,
  language?: string
): Promise<string> {
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    AZURE_SPEECH_KEY!,
    AZURE_SPEECH_REGION!
  );

  // Set language
  const lang = language || "en-US";
  speechConfig.speechRecognitionLanguage = lang;

  // Resolve audio file path
  const audioFilePath = path.resolve(audioFile);

  // Check if file exists
  try {
    await fs.access(audioFilePath);
  } catch {
    throw new Error(`Audio file not found: ${audioFilePath}`);
  }

  const audioConfig = sdk.AudioConfig.fromWavFileInput(
    await fs.readFile(audioFilePath)
  );
  const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);

  return new Promise((resolve, reject) => {
    recognizer.recognizeOnceAsync(
      (result) => {
        if (result.reason === sdk.ResultReason.RecognizedSpeech) {
          recognizer.close();
          resolve(result.text);
        } else if (result.reason === sdk.ResultReason.NoMatch) {
          recognizer.close();
          reject(new Error("No speech could be recognized from the audio file"));
        } else {
          recognizer.close();
          reject(
            new Error(
              `Speech recognition failed: ${result.errorDetails}`
            )
          );
        }
      },
      (error) => {
        recognizer.close();
        reject(new Error(`Speech recognition error: ${error}`));
      }
    );
  });
}

// List available voices
async function listVoices(locale?: string): Promise<string> {
  const speechConfig = sdk.SpeechConfig.fromSubscription(
    AZURE_SPEECH_KEY!,
    AZURE_SPEECH_REGION!
  );

  const synthesizer = new sdk.SpeechSynthesizer(speechConfig);

  return new Promise((resolve, reject) => {
    synthesizer.getVoicesAsync(
      locale,
      (result) => {
        if (result.reason === sdk.ResultReason.VoicesListRetrieved) {
          const voices = result.voices.map((voice) => ({
            name: voice.shortName,
            displayName: voice.localName,
            locale: voice.locale,
            gender: voice.gender === 1 ? "Female" : voice.gender === 2 ? "Male" : "Unknown",
            voiceType: voice.voiceType === 1 ? "Neural" : "Standard",
          }));

          synthesizer.close();
          resolve(JSON.stringify(voices, null, 2));
        } else {
          synthesizer.close();
          reject(new Error(`Failed to retrieve voices: ${result.errorDetails}`));
        }
      },
      (error) => {
        synthesizer.close();
        reject(new Error(`Error retrieving voices: ${error}`));
      }
    );
  });
}

// Register tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "text_to_speech",
        description:
          "Convert text to speech using Microsoft Azure Text-to-Speech service. Supports multiple languages and voices. Returns the path to the generated audio file.",
        inputSchema: {
          type: "object",
          properties: {
            text: {
              type: "string",
              description: "The text to convert to speech",
            },
            outputFile: {
              type: "string",
              description:
                "Optional output file path (relative or absolute). If not provided, will use a temporary file with timestamp.",
            },
            voice: {
              type: "string",
              description:
                "Optional voice name (e.g., 'en-US-JennyNeural', 'en-GB-SoniaNeural', 'es-ES-ElviraNeural'). Use list_voices to see available options. Defaults to 'en-US-JennyNeural'.",
            },
            language: {
              type: "string",
              description:
                "Optional language code (e.g., 'en-US', 'es-ES', 'fr-FR'). Defaults to 'en-US'.",
            },
          },
          required: ["text"],
        },
      },
      {
        name: "speech_to_text",
        description:
          "Transcribe speech from an audio file using Microsoft Azure Speech-to-Text service. Supports WAV format (recommended) and other common audio formats. Returns the transcribed text.",
        inputSchema: {
          type: "object",
          properties: {
            audioFile: {
              type: "string",
              description:
                "Path to the audio file to transcribe (WAV format recommended)",
            },
            language: {
              type: "string",
              description:
                "Optional language code (e.g., 'en-US', 'es-ES', 'fr-FR'). Defaults to 'en-US'.",
            },
          },
          required: ["audioFile"],
        },
      },
      {
        name: "list_voices",
        description:
          "List all available Text-to-Speech voices from Microsoft Azure Speech service. Optionally filter by locale. Returns a JSON array of voice information including name, display name, locale, gender, and type (Neural/Standard).",
        inputSchema: {
          type: "object",
          properties: {
            locale: {
              type: "string",
              description:
                "Optional locale to filter voices (e.g., 'en-US', 'es-ES'). If not provided, lists all available voices.",
            },
          },
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const { name, arguments: args } = request.params;

    switch (name) {
      case "text_to_speech": {
        const validated = textToSpeechSchema.parse(args);
        const result = await textToSpeech(
          validated.text,
          validated.outputFile,
          validated.voice,
          validated.language
        );
        return {
          content: [{ type: "text", text: result }],
        };
      }

      case "speech_to_text": {
        const validated = speechToTextSchema.parse(args);
        const result = await speechToText(
          validated.audioFile,
          validated.language
        );
        return {
          content: [
            {
              type: "text",
              text: `Transcription: ${result}`,
            },
          ],
        };
      }

      case "list_voices": {
        const validated = listVoicesSchema.parse(args);
        const result = await listVoices(validated.locale);
        return {
          content: [
            {
              type: "text",
              text: `Available voices:\n${result}`,
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: "text", text: `Error: ${errorMessage}` }],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Microsoft Azure Speech MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
