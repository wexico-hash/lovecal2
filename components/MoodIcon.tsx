
import React from 'react';
import { MoodType } from '../types';

export const MoodIcon: React.FC<{ mood: MoodType }> = ({ mood }) => {
  switch (mood) {
    case MoodType.POSITIVE:
      return <span title="Positive" className="text-green-500">😊</span>;
    case MoodType.NEUTRAL:
      return <span title="Neutral" className="text-gray-400">😐</span>;
    case MoodType.TENSE:
      return <span title="Tense" className="text-orange-500">😟</span>;
    case MoodType.CONFLICT:
      return <span title="Conflict" className="text-red-600">🔥</span>;
    default:
      return null;
  }
};
