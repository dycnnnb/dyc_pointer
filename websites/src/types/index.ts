export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  plan: 'free' | 'pro' | 'enterprise';
}

export interface UsageStats {
  totalClicks: number;
  aiInteractions: number;
  productivityScore: number;
  activeDays: number;
}

export interface Feature {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  icon: string;
}

export interface Activity {
  id: string;
  type: 'click' | 'ai' | 'setting' | 'error';
  message: string;
  timestamp: Date;
}

export interface ChartData {
  name: string;
  value: number;
  color?: string;
}
