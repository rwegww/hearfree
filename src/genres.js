import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const GENRES_MAP_PATH = path.join(DATA_DIR, 'genres-map.json');

export const STANDARD_GENRES = [
  'Rap / Hip-Hop',
  'Nhạc Buồn / Tâm Trạng',
  'V-Pop / Nhạc Trẻ',
  'Lo-Fi / Chill',
  'Remix / EDM',
  'Indie / Acoustic',
  'US-UK / Pop',
  'Bolero / Trữ Tình',
  'Khác'
];

let overridesCache = {};

export async function loadGenreOverrides() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(GENRES_MAP_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    overridesCache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    overridesCache = {};
  }
  return overridesCache;
}

export function getTrackGenreOverride(id) {
  return overridesCache[id] || '';
}

export async function setTrackGenreOverride(id, genre) {
  const cleanGenre = String(genre || '').trim();
  if (!cleanGenre) {
    delete overridesCache[id];
  } else {
    overridesCache[id] = cleanGenre;
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(GENRES_MAP_PATH, JSON.stringify(overridesCache, null, 2), 'utf8');
  return overridesCache[id] || '';
}

function hasAny(haystack, keywords) {
  return keywords.some((kw) => haystack.includes(kw));
}

/**
 * Classifies a track into a genre using user overrides, metadata keywords, or embedded genre tag.
 */
export function classifyTrack({ id, title = '', artist = '', album = '', folder = '', rawGenre = '' }) {
  if (id && overridesCache[id]) {
    return overridesCache[id];
  }

  const titleNorm = String(title).normalize('NFC').toLowerCase();
  const fullNorm = `${title} ${artist} ${album} ${rawGenre}`.normalize('NFC').toLowerCase();

  if (hasAny(fullNorm, ['lofi', 'lo-fi', 'chillhop', 'midnight lo-fi', 'rainy window', 'study beats', 'chill mix'])) {
    return 'Lo-Fi / Chill';
  }

  if (hasAny(fullNorm, ['vinahouse', 'nonstop', 'remix', 'edm', 'bass boosted', 'club mix', 'house mix', 'sped up'])) {
    return 'Remix / EDM';
  }

  if (hasAny(fullNorm, ['bolero', 'trữ tình', 'nhạc vàng', 'quê hương', 'tân cổ'])) {
    return 'Bolero / Trữ Tình';
  }

  if (hasAny(fullNorm, ['nhạc buồn', 'tâm trạng', 'thất tình', 'lullaby', 'trời mưa', 'mưa tên em', 'đáng ra anh không nên', 'cô đơn', 'sad song', 'sad music', 'nhạc suy', 'vùng an toàn'])) {
    return 'Nhạc Buồn / Tâm Trạng';
  }

  const explicitRapTitle = hasAny(titleNorm, ['rap', 'mixtape', 'cypher', 'freestyle', 'hustlang', 'slatt']);
  if (!explicitRapTitle && hasAny(fullNorm, [
    'anh trai say hi', 'anh trai "say hi"', 'em xinh', 'amee', 'sơn tùng', 'hoàng thùy linh',
    'erik', 'đức phúc', 'hòa minzy', 'bích phương', 'soobin', 'mono', 'tăng duy tân', 'vpop', 'v-pop',
    'chờ anh về', 'ex\'s hate me', 'cao ốc 20'
  ])) {
    return 'V-Pop / Nhạc Trẻ';
  }

  if (hasAny(fullNorm, [
    'rap', 'hip hop', 'hip-hop', 'mixtape', 'cypher', 'freestyle', 'hustlang', 'robber',
    'b ray', 'bray', '7dnight', '24k.right', '24kright', 'gill', 'rpt', 'mck', 'tlinh',
    'obito', 'wxrdie', 'low g', 'đen vâu', 'binz', 'karik', 'wowy', 'suboi', 'datmaniac',
    'b wine', 'young h', 'youngpuppy', 'rz mas', 'evb records', 'j cole', 'kendrick',
    'eminem', 'drake', 'travis scott', 'cho bảo', 'lé drama', 'slatt on', '1tinhyeu'
  ])) {
    return 'Rap / Hip-Hop';
  }

  if (hasAny(fullNorm, ['indie', 'acoustic', 'guitar', 'unplugged', 'vũ.', 'ngọt', 'cá hồi hoang', 'chillies', 'da lab', 'thịnh suy'])) {
    return 'Indie / Acoustic';
  }

  if (hasAny(fullNorm, [
    'taylor swift', 'the weeknd', 'ariana grande', 'ed sheeran', 'justin bieber', 'bruno mars',
    'billie eilish', 'charlie puth', 'maroon 5', 'post malone', 'dua lipa', 'sza', 'keshi',
    'joji', 'alan walker', 'us-uk', 'usuk'
  ])) {
    return 'US-UK / Pop';
  }

  const cleanRaw = String(rawGenre || '').trim();
  if (cleanRaw && !['music', 'other', 'unknown', 'khác'].includes(cleanRaw.toLowerCase())) {
    return cleanRaw;
  }

  return 'Khác';
}

export function cleanYoutubeTitle(title) {
  return String(title || '')
    .replace(/\[(?:Official|Lyric|MV|Audio|Visualizer|Performance)[^\]]*\]/gi, '')
    .replace(/\|\s*(?:Official|MV|Lyrics?|Audio|Visualizer|Performance).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanSeedArtist(artist) {
  return String(artist || '')
    .split(',')[0]
    .replace(/\b(official|channel|records|music|entertainment|topic|vevo)\b/gi, '')
    .replace(/[-–|]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Builds YouTube search queries for discovering similar songs of the target genre.
 */
export function buildSimilarSearchQueries(genre, seedTrack) {
  const queries = [];
  const effectiveGenre = genre || seedTrack?.genre || 'Khác';
  const seedArtist = cleanSeedArtist(seedTrack?.artist);
  const seedTitle = cleanYoutubeTitle(seedTrack?.title || '');

  const genreTemplates = {
    'Rap / Hip-Hop': [
      'nhạc rap việt hay official audio',
      'rap việt chill melodic hip hop official audio',
      'vietnamese rap underground song official mv'
    ],
    'Nhạc Buồn / Tâm Trạng': [
      'nhạc buồn tâm trạng việt hay nhất official audio',
      'nhạc rap buồn sâu lắng việt official mv',
      'ballad buồn nhẹ nhàng việt nam official audio'
    ],
    'V-Pop / Nhạc Trẻ': [
      'nhạc trẻ vpop hay nhất hiện nay official audio',
      'bài hát vpop thịnh hành official mv',
      'nhạc pop việt nam nhẹ nhàng cuốn hút official audio'
    ],
    'Lo-Fi / Chill': [
      'lofi chill beats relax study single track',
      'vietnamese lofi chill song official audio',
      'ambient lofi hip hop chill track'
    ],
    'Remix / EDM': [
      'nhạc trẻ remix hay nhất official audio',
      'edm chill vocal track official audio',
      'deep house remix vietnamese song'
    ],
    'Indie / Acoustic': [
      'nhạc indie việt chill hay nhất official audio',
      'acoustic guitar ballad việt nam official audio',
      'nhạc indie nhẹ nhàng thư giãn'
    ],
    'US-UK / Pop': [
      'us uk pop chill hit song official audio',
      'english r&b pop song official audio',
      'modern pop hit track official audio'
    ],
    'Bolero / Trữ Tình': [
      'nhạc bolero trữ tình hay nhất official audio',
      'tình khúc bolero ngọt ngào sâu lắng'
    ]
  };

  if (seedArtist && seedArtist.length >= 2 && !['nhạc của hoa', 'addictive music', 'raybright', 'vie channel', 'chokie nguyen'].includes(seedArtist.toLowerCase())) {
    queries.push(`${seedArtist} ${effectiveGenre === 'Khác' ? 'nhạc hay' : effectiveGenre} official audio`);
  }

  if (seedTitle && seedTitle.length >= 4 && effectiveGenre !== 'Khác') {
    const shortTitle = seedTitle.split(/[-|()]/)[0].trim();
    if (shortTitle.length >= 3) {
      queries.push(`nhạc giống ${shortTitle} ${effectiveGenre} audio`);
    }
  }

  const templates = genreTemplates[effectiveGenre] || [
    `${effectiveGenre} song official audio`,
    'nhạc việt hay nhẹ nhàng official audio'
  ];

  // Shuffle templates slightly so repeated plays don't always hit the exact same first query
  const shuffled = [...templates].sort(() => Math.random() - 0.5);
  queries.push(...shuffled);

  return Array.from(new Set(queries));
}

