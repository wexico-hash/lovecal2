
import { GoogleGenAI, Type } from "@google/genai";
import { MoodType, CorrelationAnalysis } from "../types";

const getAI = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

export const analyzeChatMood = async (chatContent: string): Promise<{ mood: MoodType; summary: string }> => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Analyze the following chat segment and determine the overall mood of the interaction. 
    Choose from: POSITIVE, NEUTRAL, TENSE, CONFLICT. 
    Also provide a very short (1 sentence) summary.
    
    Chat: ${chatContent.substring(0, 2000)}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          mood: { type: Type.STRING, description: "One of: POSITIVE, NEUTRAL, TENSE, CONFLICT" },
          summary: { type: Type.STRING }
        },
        required: ["mood", "summary"]
      }
    }
  });

  try {
    return JSON.parse(response.text || '{}');
  } catch (e) {
    return { mood: MoodType.NEUTRAL, summary: "Could not analyze chat segment." };
  }
};

export const analyzeBatchChatMood = async (dailyChats: Record<string, string>): Promise<Array<{ date: string; mood: MoodType; summary: string }>> => {
  const ai = getAI();
  
  // Prepare input data for the model, limiting each day's content to save tokens if necessary
  const inputParts = Object.entries(dailyChats).map(([date, content]) => {
    return `Date: ${date}\nContent: ${content.substring(0, 1000)}\n---`;
  });

  if (inputParts.length === 0) return [];

  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Analyze the mood of the chat logs for each date provided below.
    For each date, determine the mood (POSITIVE, NEUTRAL, TENSE, CONFLICT) and a 1-sentence summary.
    
    Data:
    ${inputParts.join('\n')}`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            date: { type: Type.STRING },
            mood: { type: Type.STRING, description: "One of: POSITIVE, NEUTRAL, TENSE, CONFLICT" },
            summary: { type: Type.STRING }
          },
          required: ["date", "mood", "summary"]
        }
      }
    }
  });

  try {
    return JSON.parse(response.text || '[]');
  } catch (e) {
    console.error("Batch analysis parsing failed", e);
    return [];
  }
};

export const correlateCycleAndMood = async (data: string): Promise<CorrelationAnalysis> => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: 'gemini-3-pro-preview',
    contents: `You are an empathetic relationship expert. I am providing you with a list of dates, whether a menstrual period was occurring, and the detected mood/conflict status for those days.
    
    Data: ${data}
    
    Please perform a deep thinking analysis:
    1. Identify if there is a statistical or emotional correlation between cycle phases (especially period days) and conflicts.
    2. Provide an empathetic summary for the partner to understand the patterns.
    3. Give 3 actionable recommendations on how to handle these specific days better.
    
    Return the result in JSON format.`,
    config: {
      thinkingConfig: { thinkingBudget: 32768 },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          correlationLevel: { type: Type.NUMBER, description: "0-100 indicating strength of correlation" },
          recommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ["summary", "correlationLevel", "recommendations"]
      }
    }
  });

  try {
    return JSON.parse(response.text || '{}');
  } catch (e) {
    return {
      summary: "We couldn't generate a report with the current data. Try logging more days or importing more chats.",
      correlationLevel: 0,
      recommendations: [
        "Continue logging your daily mood and period days.",
        "Sync chat history for better emotional context.",
        "Maintain open and empathetic communication with your partner."
      ]
    };
  }
};
