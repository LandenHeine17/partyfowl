// Persists settings and per-host voice choices to data/settings.json.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { clampExaggeration, DEFAULT_HOST, HOSTS, hostInfo, type HostId, type VoiceConfig } from '../shared/hosts.ts';
import type { RoomSettings } from '../shared/protocol.ts';

interface Saved {
  settings: Partial<RoomSettings>;
  voices: Partial<Record<HostId, VoiceConfig>>;
}

export interface FeedbackEntry {
  at: string;
  name: string;
  color: string;
  /** Sent from the internet address rather than the home Wi-Fi. */
  online: boolean;
  /** The last game started before this note, for context. */
  lastGame: string | null;
  text: string;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  aiEnabled: false,
  aiTheme: '',
  familyFriendly: false,
  musicOn: true,
  narratorOn: true,
  host: DEFAULT_HOST,
};

export class Store {
  private file: string;
  private data: Saved = { settings: {}, voices: {} };
  private timer: NodeJS.Timeout | null = null;

  constructor(root: string) {
    this.file = path.join(root, 'data', 'settings.json');
    try {
      if (existsSync(this.file)) this.data = { settings: {}, voices: {}, ...JSON.parse(readFileSync(this.file, 'utf8')) };
    } catch (err) {
      console.warn('[store] could not read settings, using defaults:', (err as Error).message);
    }
  }

  settings(): RoomSettings {
    const s = { ...DEFAULT_SETTINGS, ...this.data.settings, aiEnabled: false }; // AI always starts off
    if (!HOSTS.some((h) => h.id === s.host)) s.host = DEFAULT_HOST;
    return s;
  }

  saveSettings(s: RoomSettings) {
    this.data.settings = s;
    this.flush();
  }

  voice(host: HostId): VoiceConfig {
    const v: VoiceConfig = { ...hostInfo(host).voice, ...this.data.voices[host] };
    if (v.exaggeration !== undefined) v.exaggeration = clampExaggeration(v.exaggeration); // older saves went up to 1.5
    return v;
  }

  allVoices(): Record<HostId, VoiceConfig> {
    return Object.fromEntries(HOSTS.map((h) => [h.id, this.voice(h.id)])) as Record<HostId, VoiceConfig>;
  }

  saveVoice(host: HostId, v: VoiceConfig) {
    this.data.voices[host] = v;
    this.flush();
  }

  resetVoice(host: HostId) {
    delete this.data.voices[host];
    this.flush();
  }

  /** Player feedback: one JSON line per note in data/feedback.jsonl (a crash can't lose earlier ones). */
  addFeedback(entry: FeedbackEntry) {
    try {
      const file = path.join(path.dirname(this.file), 'feedback.jsonl');
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(file, JSON.stringify(entry) + '\n');
      return true;
    } catch (err) {
      console.error('[store] could not save feedback:', (err as Error).message);
      return false;
    }
  }

  private flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try {
        mkdirSync(path.dirname(this.file), { recursive: true });
        writeFileSync(this.file, JSON.stringify(this.data, null, 2));
      } catch (err) {
        console.error('[store] could not save settings:', (err as Error).message);
      }
    }, 200);
  }
}
