
export enum MoodType {
  POSITIVE = 'POSITIVE',
  NEUTRAL = 'NEUTRAL',
  TENSE = 'TENSE',
  CONFLICT = 'CONFLICT'
}

export interface DayData {
  date: string; // ISO format
  isPeriod: boolean;
  mood?: MoodType;
  note?: string;
  chatSnippet?: string;
  hasPhoto?: boolean;
  photos?: string[];
}

export interface CorrelationAnalysis {
  summary: string;
  correlationLevel: number; // 0 to 100
  recommendations: string[];
}

export interface ChatLogEntry {
  date: string;
  message: string;
  sender: string;
}
