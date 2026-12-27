// Ported and adapted from Scentora shared/musicStyle.ts for FlowStage Sound Stage & Lyria 3 / 3.5

export const musicStyles = [
  {
    id: 'cinematic',
    label: '电影叙事 Cinematic',
    arrangement: 'cinematic piano and warm strings, gradual emotional lift, restrained percussion',
    lyricDirection: '沿人物经历写起承转合，副歌有希望感与画面余韵',
  },
  {
    id: 'ambient',
    label: '舒缓氛围 Ambient',
    arrangement: 'airy ambient pads, soft felt piano, spacious atmospheric textures',
    lyricDirection: '用安静、留白的短句和细腻感官意象表达情绪流动',
  },
  {
    id: 'piano',
    label: '温柔钢琴 Piano',
    arrangement: 'intimate felt piano, warm sustained cello and strings, restrained dynamics',
    lyricDirection: '用细腻真诚的叙事和温柔副歌表达陪伴与共鸣',
  },
  {
    id: 'acoustic',
    label: '清新原声 Acoustic',
    arrangement: 'gentle acoustic guitar, organic hand percussion, warm upright bass',
    lyricDirection: '用亲近生活的自然语言写轻快而不喧闹的主歌与副歌',
  },
  {
    id: 'lofi',
    label: '松弛 Lo-fi',
    arrangement: 'mellow lo-fi beat, dusty Rhodes keys, subtle vinyl warmth, soft bass',
    lyricDirection: '用口语化、松弛的句子表达城市夜色中的喘息与独处',
  },
  {
    id: 'electronic',
    label: '轻电子 Electronic',
    arrangement: 'clean synth arpeggios, soft electronic pulse, modern minimal production',
    lyricDirection: '用简洁现代的意象与清晰节律写歌词',
  },
  {
    id: 'jazz',
    label: '轻爵士 Jazz',
    arrangement: 'soft jazz piano, brushed snare drums, upright bass, subtle warm brass',
    lyricDirection: '用轻松优雅的都市画面与自然韵律写词',
  },
  {
    id: 'chinese',
    label: '东方器乐 Chinese',
    arrangement: 'modern Chinese instrumental, guzheng and bamboo flute, gentle contemporary percussion',
    lyricDirection: '用节制典雅的中文意象表达季节、山水与光影',
  },
  {
    id: 'nature',
    label: '自然声景 Nature',
    arrangement: 'organic soundscape with subtle rain, wind and forest ambience, sparse tonal motifs',
    lyricDirection: '围绕自然景物写可轻声吟唱的短句',
  },
] as const;

export type MusicStyleId = (typeof musicStyles)[number]['id'];
export type MusicEnergy = 'slow' | 'balanced' | 'upbeat';
export type MusicLengthMode = 'clip' | 'full';
export type MusicVocalMode = 'instrumental' | 'song';

export const musicEnergies: Record<MusicEnergy, { label: string; direction: string }> = {
  slow: { label: '舒缓', direction: 'slow, unhurried pace and low intensity' },
  balanced: { label: '适中', direction: 'moderate tempo and gentle cinematic movement' },
  upbeat: { label: '轻快', direction: 'light upbeat pulse without overpowering the narration' },
};

export function buildLyriaMusicPrompt(input: {
  vocalMode: MusicVocalMode;
  styleId: MusicStyleId;
  energy: MusicEnergy;
  theme: string;
  lengthMode: MusicLengthMode;
  targetSeconds?: number;
}): string {
  const style = musicStyles.find((s) => s.id === input.styleId) || musicStyles[0];
  const energyInfo = musicEnergies[input.energy] || musicEnergies.slow;
  const duration =
    input.lengthMode === 'full' && input.targetSeconds
      ? `Create one coherent original ${input.vocalMode === 'song' ? 'song' : 'instrumental piece'} around ${Math.round(input.targetSeconds)} seconds long, with a distinct introduction, development, and ending. This must be a single continuous composition, not repeated 30-second clips.`
      : 'Create an original 30-second music clip.';
  const common = `${duration} ${style.label} style inspired by this film theme: ${input.theme}. Arrangement: ${style.arrangement}. Tempo and energy: ${energyInfo.direction}. Do not imitate any existing copyrighted song or real performer's voice.`;

  return input.vocalMode === 'song'
    ? `${common} Write and sing original Chinese lyrics with a verse, chorus${input.lengthMode === 'full' ? ', a contrasting bridge and a concluding refrain' : ''}. Lyric direction: ${style.lyricDirection}. Include the sung lyrics in the text response.`
    : `${common} Instrumental only: no vocals and no lyrics. Leave clear sonic space for spoken narration.`;
}
