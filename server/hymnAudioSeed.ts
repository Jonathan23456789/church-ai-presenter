import { TARGET_SAMPLE_RATE } from '../src/shared/audioDsp';

export interface MelodyNote {
  midi: number; // 0 = rest
  beats: number;
}

export interface PublicDomainMelodyDef {
  titleMatch: string;
  trackTitle: string;
  bpm: number;
  notes: MelodyNote[];
}

/**
 * Deterministic harmonic PCM synthesizer for traditional public-domain melodies
 * AND for realistic unit-test simulation (singing, humming, whistling, noise, pitch/tempo shift).
 */
export function synthesizeMelodyPcm(
  notes: MelodyNote[],
  bpm: number,
  options?: {
    sampleRate?: number;
    transposeSemitones?: number;
    tempoMultiplier?: number;
    noiseLevel?: number;
    pureSine?: boolean; // e.g., whistling
    humTone?: boolean; // warm fundamental-heavy humming
    vibratoDepthSemitones?: number;
    vibratoRateHz?: number;
    seed?: number;
  }
): Float32Array {
  const sr = options?.sampleRate || TARGET_SAMPLE_RATE;
  const transpose = options?.transposeSemitones || 0;
  const tempoMult = options?.tempoMultiplier || 1;
  const noiseLevel = options?.noiseLevel || 0;
  const pureSine = Boolean(options?.pureSine);
  const humTone = Boolean(options?.humTone);
  const vibDepth = options?.vibratoDepthSemitones ?? 0;
  const vibRate = options?.vibratoRateHz ?? 5.2;

  const secPerBeat = 60 / (bpm * tempoMult);
  const totalSamples = Math.max(
    1,
    Math.round(notes.reduce((acc, n) => acc + n.beats * secPerBeat * sr, 0))
  );
  const out = new Float32Array(totalSamples);

  // Deterministic PRNG for reproducible background noise in tests
  let rngState = options?.seed ?? 133742;
  const nextRand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296 - 0.5;
  };

  let cursor = 0;
  let phase1 = 0;
  let phase2 = 0;
  let phase3 = 0;

  for (const note of notes) {
    const len = Math.max(1, Math.round(note.beats * secPerBeat * sr));
    const attack = Math.min(Math.floor(len * 0.12), Math.floor(0.03 * sr));
    const release = Math.min(Math.floor(len * 0.18), Math.floor(0.045 * sr));

    for (let i = 0; i < len && cursor + i < out.length; i++) {
      if (note.midi <= 0) {
        out[cursor + i] = noiseLevel > 0 ? nextRand() * 2 * noiseLevel : 0;
        continue;
      }

      const tSec = (cursor + i) / sr;
      const vib = vibDepth > 0 ? Math.sin(2 * Math.PI * vibRate * tSec) * vibDepth : 0;
      const effectiveMidi = note.midi + transpose + vib;
      const freq = 440 * Math.pow(2, (effectiveMidi - 69) / 12);
      const inc = (2 * Math.PI * freq) / sr;

      phase1 += inc;
      phase2 += inc * 2;
      phase3 += inc * 3;

      let env = 1;
      if (i < attack) env = i / Math.max(1, attack);
      else if (i > len - release) env = Math.max(0, (len - i) / Math.max(1, release));

      let sample = 0;
      if (pureSine) {
        sample = 0.68 * Math.sin(phase1);
      } else if (humTone) {
        sample = 0.62 * Math.sin(phase1) + 0.14 * Math.sin(phase2) + 0.04 * Math.sin(phase3);
      } else {
        // Warm organ/choral reed harmonic timbre
        sample = 0.52 * Math.sin(phase1) + 0.24 * Math.sin(phase2) + 0.11 * Math.sin(phase3);
      }

      const noise = noiseLevel > 0 ? nextRand() * 2 * noiseLevel : 0;
      out[cursor + i] = Math.max(-0.98, Math.min(0.98, sample * env + noise));
    }
    cursor += len;
  }

  return out;
}

// Traditional Public-Domain Hymn Melodies (MIDI note numbers: C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, B4 = 71, C5 = 72)
export const PUBLIC_DOMAIN_MELODIES: PublicDomainMelodyDef[] = [
  {
    // New Britain (3/4): Amazing Grace
    titleMatch: 'Amazing Grace',
    trackTitle: 'New Britain (Traditional Melody)',
    bpm: 88,
    notes: [
      { midi: 62, beats: 1 }, // D4
      { midi: 67, beats: 2 }, // G4
      { midi: 71, beats: 0.5 }, // B4
      { midi: 67, beats: 0.5 }, // G4
      { midi: 71, beats: 2 }, // B4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 2 }, // G4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 2 }, // D4
      { midi: 62, beats: 1 }, // D4
      { midi: 67, beats: 2 }, // G4
      { midi: 71, beats: 0.5 }, // B4
      { midi: 67, beats: 0.5 }, // G4
      { midi: 71, beats: 2 }, // B4
      { midi: 69, beats: 1 }, // A4
      { midi: 74, beats: 3 }, // D5
    ],
  },
  {
    // Nicaea: Holy, Holy, Holy
    titleMatch: 'Holy, Holy, Holy',
    trackTitle: 'Nicaea (Traditional Melody)',
    bpm: 96,
    notes: [
      { midi: 60, beats: 1 }, // C4
      { midi: 60, beats: 1 }, // C4
      { midi: 64, beats: 1 }, // E4
      { midi: 64, beats: 1 }, // E4
      { midi: 67, beats: 2 }, // G4
      { midi: 67, beats: 2 }, // G4
      { midi: 69, beats: 1 }, // A4
      { midi: 69, beats: 1 }, // A4
      { midi: 69, beats: 1 }, // A4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 2 }, // G4
      { midi: 64, beats: 2 }, // E4
      { midi: 67, beats: 1.5 }, // G4
      { midi: 67, beats: 0.5 }, // G4
      { midi: 67, beats: 1 }, // G4
      { midi: 67, beats: 1 }, // G4
      { midi: 72, beats: 1 }, // C5
      { midi: 71, beats: 1 }, // B4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 1 }, // G4
    ],
  },
  {
    // Toplady: Rock of Ages
    titleMatch: 'صخر الدهور',
    trackTitle: 'Toplady (Traditional Melody)',
    bpm: 92,
    notes: [
      { midi: 67, beats: 1.5 }, // G4
      { midi: 69, beats: 0.5 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 64, beats: 1 }, // E4
      { midi: 72, beats: 1.5 }, // C5
      { midi: 69, beats: 0.5 }, // A4
      { midi: 67, beats: 2 }, // G4
      { midi: 62, beats: 1.5 }, // D4
      { midi: 64, beats: 0.5 }, // E4
      { midi: 65, beats: 1 }, // F4
      { midi: 62, beats: 1 }, // D4
      { midi: 64, beats: 1.5 }, // E4
      { midi: 65, beats: 0.5 }, // F4
      { midi: 67, beats: 2 }, // G4
    ],
  },
  {
    // Ville du Havre: It Is Well with My Soul
    titleMatch: 'It Is Well',
    trackTitle: 'Ville du Havre (Traditional Melody)',
    bpm: 90,
    notes: [
      { midi: 67, beats: 1 }, // G4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 2 }, // E4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 1 }, // D4
      { midi: 64, beats: 1 }, // E4
      { midi: 65, beats: 1 }, // F4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 3 }, // E4
      { midi: 72, beats: 2 }, // C5 (chorus: It is well)
      { midi: 72, beats: 1 }, // C5
      { midi: 71, beats: 1 }, // B4
      { midi: 69, beats: 2 }, // A4
      { midi: 71, beats: 2 }, // B4
      { midi: 72, beats: 2 }, // C5
    ],
  },
  {
    // Converse: What a Friend We Have in Jesus
    titleMatch: 'What a Friend',
    trackTitle: 'Converse (Traditional Melody)',
    bpm: 96,
    notes: [
      { midi: 69, beats: 1.5 }, // A4
      { midi: 69, beats: 0.5 }, // A4
      { midi: 70, beats: 1 }, // Bb4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 62, beats: 2 }, // D4
      { midi: 60, beats: 1 }, // C4
      { midi: 65, beats: 1 }, // F4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 3 }, // E4
    ],
  },
  {
    // Crimond / Psalm 23 Arabic
    titleMatch: 'الرب راعيّ',
    trackTitle: 'Crimond (Psalm 23 Melody)',
    bpm: 90,
    notes: [
      { midi: 65, beats: 1 }, // F4
      { midi: 69, beats: 1 }, // A4
      { midi: 70, beats: 1 }, // Bb4
      { midi: 72, beats: 2 }, // C5
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 2 }, // F4
      { midi: 67, beats: 1 }, // G4
      { midi: 69, beats: 1 }, // A4
      { midi: 70, beats: 1 }, // Bb4
      { midi: 69, beats: 1 }, // A4
      { midi: 67, beats: 2 }, // G4
      { midi: 65, beats: 2 }, // F4
    ],
  },
  {
    // Psalm 103 Arabic Setting
    titleMatch: 'باركي يا نفسي الرب',
    trackTitle: 'Psalm 103 Worship Melody',
    bpm: 100,
    notes: [
      { midi: 64, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 71, beats: 1.5 },
      { midi: 69, beats: 0.5 },
      { midi: 67, beats: 2 },
      { midi: 65, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1.5 },
      { midi: 64, beats: 0.5 },
      { midi: 60, beats: 3 },
    ],
  },
  {
    // Psalm 148 Praise Melody
    titleMatch: 'سبحوا الرب من السماوات',
    trackTitle: 'Psalm 148 Alleluia Melody',
    bpm: 108,
    notes: [
      { midi: 60, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 72, beats: 2 },
      { midi: 71, beats: 1 },
      { midi: 72, beats: 1 },
      { midi: 74, beats: 1 },
      { midi: 72, beats: 2 },
      { midi: 69, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 67, beats: 2 },
    ],
  },
  {
    // Coptic: Ten-ou-osht
    titleMatch: 'تين أو أوشت',
    trackTitle: 'Ten-ou-osht Traditional Chant',
    bpm: 84,
    notes: [
      { midi: 62, beats: 1.5 }, // D4
      { midi: 65, beats: 0.5 }, // F4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 1 }, // D4
      { midi: 67, beats: 1.5 }, // G4
      { midi: 65, beats: 0.5 }, // F4
      { midi: 64, beats: 1.5 }, // E4
      { midi: 62, beats: 0.5 }, // D4
      { midi: 60, beats: 1 }, // C4
      { midi: 62, beats: 2 }, // D4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 2 }, // D4
    ],
  },
  {
    // Coptic: Agios O Theos
    titleMatch: 'أجيوس أو ثيئوس',
    trackTitle: 'Agios O Theos Traditional Chant',
    bpm: 80,
    notes: [
      { midi: 64, beats: 1.5 }, // E4
      { midi: 65, beats: 0.5 }, // F4
      { midi: 67, beats: 1.5 }, // G4
      { midi: 69, beats: 0.5 }, // A4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 2 }, // E4
      { midi: 67, beats: 1 }, // G4
      { midi: 65, beats: 1 }, // F4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 1 }, // D4
      { midi: 64, beats: 2.5 }, // E4
    ],
  },
  {
    // Coptic: Ni-ethnos Tiro
    titleMatch: 'ني إثنوس تيرو',
    trackTitle: 'Ni-ethnos Tiro Chant',
    bpm: 94,
    notes: [
      { midi: 60, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 65, beats: 1 },
      { midi: 67, beats: 2 },
      { midi: 65, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 60, beats: 2 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 60, beats: 2 },
    ],
  },
  {
    // Coptic: Ep-oro (King of Peace)
    titleMatch: 'إبؤرو',
    trackTitle: 'Ep-oro Traditional Coptic Chant',
    bpm: 82,
    notes: [
      { midi: 62, beats: 1 }, // D4
      { midi: 64, beats: 1 }, // E4
      { midi: 65, beats: 2 }, // F4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 1 }, // D4
      { midi: 69, beats: 1.5 }, // A4
      { midi: 67, beats: 0.5 }, // G4
      { midi: 65, beats: 1.5 }, // F4
      { midi: 64, beats: 0.5 }, // E4
      { midi: 62, beats: 2.5 }, // D4
    ],
  },
  {
    // Coptic: Ti-shori
    titleMatch: 'تي شوري',
    trackTitle: 'Ti-shori Golden Censer Chant',
    bpm: 86,
    notes: [
      { midi: 64, beats: 1 },
      { midi: 67, beats: 1.5 },
      { midi: 65, beats: 0.5 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 60, beats: 1.5 },
      { midi: 62, beats: 0.5 },
      { midi: 64, beats: 2 },
      { midi: 62, beats: 2 },
    ],
  },
  {
    // Coptic: Amen Alleluia Doxa Patri
    titleMatch: 'آمين الليلويا ذوكسا باتري',
    trackTitle: 'Amen Alleluia Doxa Patri Chant',
    bpm: 92,
    notes: [
      { midi: 67, beats: 1.5 },
      { midi: 65, beats: 0.5 },
      { midi: 64, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 1.5 },
      { midi: 67, beats: 0.5 },
      { midi: 65, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 60, beats: 2 },
    ],
  },
  {
    // Knapp: Blessed Assurance (9/8 feel)
    titleMatch: 'Blessed Assurance',
    trackTitle: 'Assurance (Phoebe Knapp Melody)',
    bpm: 102,
    notes: [
      { midi: 66, beats: 1 }, // F#4
      { midi: 64, beats: 1 }, // E4
      { midi: 62, beats: 1 }, // D4
      { midi: 69, beats: 2.5 }, // A4
      { midi: 69, beats: 0.5 },
      { midi: 67, beats: 1 }, // G4
      { midi: 69, beats: 1 }, // A4
      { midi: 71, beats: 1 }, // B4
      { midi: 69, beats: 3 }, // A4
      { midi: 66, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 74, beats: 1 }, // D5
      { midi: 73, beats: 2 }, // C#5
    ],
  },
  {
    // To God Be the Glory (Doane)
    titleMatch: 'To God Be the Glory',
    trackTitle: 'To God Be the Glory (Traditional Melody)',
    bpm: 106,
    notes: [
      { midi: 62, beats: 1 },
      { midi: 62, beats: 0.5 },
      { midi: 64, beats: 0.5 },
      { midi: 66, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 2 },
      { midi: 67, beats: 1 },
      { midi: 66, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 71, beats: 2 },
      { midi: 69, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 66, beats: 2 },
    ],
  },
  {
    // Slane: Be Thou My Vision
    titleMatch: 'Be Thou My Vision',
    trackTitle: 'Slane (Traditional Irish Melody)',
    bpm: 94,
    notes: [
      { midi: 63, beats: 1 }, // Eb4
      { midi: 63, beats: 1 },
      { midi: 65, beats: 0.5 },
      { midi: 63, beats: 0.5 },
      { midi: 60, beats: 1 }, // C4
      { midi: 58, beats: 2 }, // Bb3
      { midi: 60, beats: 1 },
      { midi: 63, beats: 1 },
      { midi: 65, beats: 1 },
      { midi: 67, beats: 1 }, // G4
      { midi: 67, beats: 2 },
      { midi: 67, beats: 1 },
      { midi: 70, beats: 2 }, // Bb4
      { midi: 72, beats: 1 }, // C5
      { midi: 70, beats: 1 },
      { midi: 67, beats: 1 },
    ],
  },
  {
    // Nettleton: Come, Thou Fount
    titleMatch: 'Come, Thou Fount',
    trackTitle: 'Nettleton (Traditional Melody)',
    bpm: 96,
    notes: [
      { midi: 65, beats: 0.5 },
      { midi: 64, beats: 0.5 },
      { midi: 62, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 65, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 72, beats: 1 },
      { midi: 70, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 65, beats: 2 },
    ],
  },
  {
    // Ein Feste Burg: A Mighty Fortress
    titleMatch: 'A Mighty Fortress',
    trackTitle: 'Ein Feste Burg (Luther Melody)',
    bpm: 92,
    notes: [
      { midi: 72, beats: 1.5 },
      { midi: 72, beats: 1 },
      { midi: 72, beats: 1 },
      { midi: 67, beats: 0.5 },
      { midi: 69, beats: 0.5 },
      { midi: 71, beats: 1 },
      { midi: 72, beats: 0.5 },
      { midi: 71, beats: 0.5 },
      { midi: 69, beats: 1 },
      { midi: 67, beats: 2 },
      { midi: 72, beats: 1 },
      { midi: 71, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 67, beats: 1 },
      { midi: 69, beats: 1 },
      { midi: 65, beats: 1 },
      { midi: 64, beats: 1 },
      { midi: 62, beats: 1 },
      { midi: 60, beats: 2 },
    ],
  },
];
