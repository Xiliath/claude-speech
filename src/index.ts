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
import { Microphone } from "node-microphone";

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

const microphoneRecognitionSchema = z.object({
  duration: z
    .number()
    .min(1)
    .max(60)
    .optional()
    .describe(
      "Optional recording duration in seconds (1-60). Defaults to 10 seconds."
    ),
  language: z
    .string()
    .optional()
    .describe(
      "Optional language code (e.g., 'en-US', 'es-ES'). Defaults to 'en-US'."
    ),
  continuous: z
    .boolean()
    .optional()
    .describe(
      "Enable continuous recognition for longer recordings. Returns all recognized phrases. Defaults to false."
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

// Microphone real-time recognition
async function recognizeFromMicrophone(
  duration?: number,
  language?: string,
  continuous?: boolean
): Promise<string> {
  const recordingDuration = (duration || 10) * 1000; // Convert to milliseconds
  const lang = language || "en-US";
  const useContinuous = continuous || false;

  const speechConfig = sdk.SpeechConfig.fromSubscription(
    AZURE_SPEECH_KEY!,
    AZURE_SPEECH_REGION!
  );
  speechConfig.speechRecognitionLanguage = lang;

  // Create push stream with audio format (16kHz, 16-bit, mono PCM)
  const audioFormat = sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1);
  const pushStream = sdk.AudioInputStream.createPushStream(audioFormat);
  const audioConfig = sdk.AudioConfig.fromStreamInput(pushStream);
  const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);

  // Initialize microphone
  const microphone = new Microphone({
    rate: 16000,
    channels: 1,
    bitwidth: 16,
    encoding: "signed-integer",
  });

  const recognizedPhrases: string[] = [];
  let isRecording = false;

  return new Promise((resolve, reject) => {
    let recordingTimeout: NodeJS.Timeout;

    // Handle microphone data
    const micStream = microphone.startRecording();
    isRecording = true;

    micStream.on("data", (data: Buffer) => {
      if (isRecording) {
        pushStream.write(data);
      }
    });

    micStream.on("error", (error: Error) => {
      isRecording = false;
      microphone.stopRecording();
      pushStream.close();
      recognizer.close();
      reject(new Error(`Microphone error: ${error.message}`));
    });

    // Handle continuous recognition
    if (useContinuous) {
      recognizer.recognized = (s, e) => {
        if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text) {
          recognizedPhrases.push(e.result.text);
        }
      };

      recognizer.canceled = (s, e) => {
        isRecording = false;
        microphone.stopRecording();
        pushStream.close();
        recognizer.stopContinuousRecognitionAsync();

        if (e.reason === sdk.CancellationReason.Error) {
          reject(new Error(`Recognition canceled: ${e.errorDetails}`));
        }
      };

      recognizer.startContinuousRecognitionAsync(
        () => {
          console.error("Continuous recognition started");
        },
        (error) => {
          isRecording = false;
          microphone.stopRecording();
          pushStream.close();
          reject(new Error(`Failed to start recognition: ${error}`));
        }
      );

      // Stop after duration
      recordingTimeout = setTimeout(() => {
        isRecording = false;
        microphone.stopRecording();
        pushStream.close();

        recognizer.stopContinuousRecognitionAsync(
          () => {
            recognizer.close();
            if (recognizedPhrases.length > 0) {
              resolve(recognizedPhrases.join(" "));
            } else {
              resolve("No speech was recognized during the recording.");
            }
          },
          (error) => {
            recognizer.close();
            reject(new Error(`Failed to stop recognition: ${error}`));
          }
        );
      }, recordingDuration);
    } else {
      // Single recognition mode
      recordingTimeout = setTimeout(() => {
        isRecording = false;
        microphone.stopRecording();
        pushStream.close();
      }, recordingDuration);

      recognizer.recognizeOnceAsync(
        (result) => {
          clearTimeout(recordingTimeout);
          isRecording = false;
          microphone.stopRecording();
          pushStream.close();
          recognizer.close();

          if (result.reason === sdk.ResultReason.RecognizedSpeech) {
            resolve(result.text);
          } else if (result.reason === sdk.ResultReason.NoMatch) {
            resolve("No speech could be recognized from the microphone.");
          } else {
            reject(new Error(`Recognition failed: ${result.errorDetails}`));
          }
        },
        (error) => {
          clearTimeout(recordingTimeout);
          isRecording = false;
          microphone.stopRecording();
          pushStream.close();
          recognizer.close();
          reject(new Error(`Speech recognition error: ${error}`));
        }
      );
    }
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
      {
        name: "recognize_from_microphone",
        description:
          "Record audio from the system microphone and transcribe it in real-time using Microsoft Azure Speech-to-Text service. Supports both single-phrase recognition and continuous recognition for longer recordings. Returns the transcribed text. Requires a microphone connected to the system and appropriate audio recording software (ALSA on Linux, SoX on Windows/macOS).",
        inputSchema: {
          type: "object",
          properties: {
            duration: {
              type: "number",
              description:
                "Optional recording duration in seconds (1-60). Defaults to 10 seconds. The recording will automatically stop after this duration.",
              minimum: 1,
              maximum: 60,
            },
            language: {
              type: "string",
              description:
                "Optional language code (e.g., 'en-US', 'es-ES', 'fr-FR'). Defaults to 'en-US'.",
            },
            continuous: {
              type: "boolean",
              description:
                "Enable continuous recognition mode for longer recordings with multiple phrases. When true, recognizes all speech during the recording duration and returns all phrases. When false (default), recognizes a single phrase and stops.",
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

      case "recognize_from_microphone": {
        const validated = microphoneRecognitionSchema.parse(args);
        const result = await recognizeFromMicrophone(
          validated.duration,
          validated.language,
          validated.continuous
        );
        return {
          content: [
            {
              type: "text",
              text: `Transcription from microphone: ${result}`,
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
