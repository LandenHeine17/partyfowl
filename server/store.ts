// Persists settings and per-host voice choices to data/settings.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_HOST, HOSTS, hostInfo, type HostId, type VoiceConfig } from '../shared/hosts.ts';
import type { RoomSettings } from '../shared/protocol.ts';

interface Saved {
  settings: Partial<RoomSettings>;
  voices: Partial<Record<HostId, VoiceConfig>>;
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
    return { ...hostInfo(host).voice, ...this.data.voices[host] };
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
