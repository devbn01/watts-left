export type Utility = 'electricity' | 'water';

/** Where a meter is, as the USMS account records it. */
export interface MeterPlace {
  address?: string;
  kampong?: string;
  mukim?: string;
  district?: string;
  postCode?: string;
}

export interface MeterSummary {
  number: string;
  utility: Utility;
  /** The property's name as USMS gives it (kampong or address). Meters with the same name are one home. */
  home: string;
  /** What the dashboard calls the home: the household's nickname, or the USMS name. */
  label: string;
  place?: MeterPlace;
  /** Raw USMS date the meter was activated. */
  since?: string;
  /** Electricity supply phase and customer category, as USMS reports them. */
  phase?: string;
  customerType?: string;
  /** Prepaid credit in BND. Negative means the meter is in debit. */
  balance?: number;
  /** Prepaid units still available (kWh or m³). Not consumption. */
  remainingUnits?: number;
  /** Raw USMS timestamp of the latest meter reading. */
  lastReadingAt?: string;
  status?: string;
  error?: string;
}

export interface Summary {
  source: 'live' | 'demo';
  updatedAt: string;
  meters: MeterSummary[];
  warnings: string[];
}

export interface DayTotal {
  /** Brunei calendar date, YYYY-MM-DD. */
  date: string;
  value: number;
  /** Sum of USMS-reported costs, present only when every interval that day had one. */
  cost?: number;
  /** Readings that made up the total, used to spot incomplete days. */
  intervals: number;
  /** Lowest hourly use between 01:00 and 05:00, when at least 3 of those hours have readings. */
  overnightMin?: number;
}

export interface HeatRow {
  date: string;
  /** Usage per hour of the day; null where USMS has no reading. */
  hours: (number | null)[];
}

export interface MonthTotal {
  month: string;
  consumption: number;
  cost?: number;
}

export interface History {
  meter: string;
  utility: Utility;
  /** Complete days only, oldest first. Today is in `today`. */
  days: DayTotal[];
  /** Average usage for each hour of the day over the last 30 complete days. */
  hourProfile: (number | null)[];
  /** The last 7 complete days, hour by hour. */
  heat: HeatRow[];
  /** Every complete day, hour by hour, for questions about a particular day. */
  hours?: HeatRow[];
  today?: { date: string; value: number; hours: (number | null)[]; lastAt: string };
  monthly: MonthTotal[];
  warnings: string[];
}
