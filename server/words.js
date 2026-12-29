const COMMON_WORDS = [
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'it',
  'for', 'not', 'on', 'with', 'as', 'you', 'do', 'at', 'this', 'but',
  'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an',
  'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up',
  'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make',
  'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
  'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look',
  'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two',
  'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want', 'give',
  'most', 'us', 'day', 'find', 'here', 'thing', 'many', 'well', 'long', 'very',
  'still', 'call', 'last', 'need', 'feel', 'try', 'ask', 'late', 'home', 'move',
  'live', 'hold', 'turn', 'hand', 'high', 'keep', 'next', 'open', 'seem', 'both',
  'life', 'walk', 'play', 'run', 'read', 'near', 'city', 'tree', 'road', 'fast',
  'slow', 'cool', 'warm', 'dark', 'blue', 'gold', 'star', 'moon', 'rain', 'wind',
  'fire', 'snow', 'lake', 'hill', 'park', 'book', 'desk', 'lamp', 'note', 'page',
  'word', 'line', 'type', 'keys', 'code', 'data', 'list', 'plan', 'goal', 'team',
  'race', 'lap', 'gear', 'fuel', 'grip', 'apex', 'grid', 'flag', 'best', 'pace',
  'jump', 'step', 'calm', 'sure', 'true', 'real', 'left', 'down', 'side', 'each',
  'much', 'form', 'part', 'place', 'world', 'small', 'large', 'great', 'early', 'young',
  'point', 'house', 'power', 'right', 'light', 'night', 'water', 'sound', 'music', 'paper',
  'story', 'river', 'field', 'ocean', 'cloud', 'stone', 'glass', 'metal', 'green', 'white',
  'black', 'short', 'clean', 'clear', 'quick', 'sharp', 'solid', 'fresh', 'quiet', 'bright',
  'happy', 'ready', 'smart', 'focus', 'speed', 'drive', 'track', 'wheel', 'brake', 'boost',
  'start', 'check', 'build', 'write', 'learn', 'teach', 'watch', 'bring', 'close', 'carry',
  'follow', 'around', 'before', 'second', 'should', 'always', 'better', 'change', 'friend', 'school',
  'system', 'number', 'people', 'simple', 'strong', 'moment', 'center', 'corner', 'engine', 'finish',
  'winner', 'player', 'laptop', 'screen', 'window', 'orange', 'purple', 'silver', 'garden', 'bridge',
  'street', 'market', 'branch', 'coding', 'typing', 'smooth', 'steady', 'signal', 'result', 'record',
  'random', 'double', 'triple', 'single', 'answer', 'reason', 'summer', 'winter', 'spring', 'autumn',
  'morning', 'evening', 'picture', 'thought', 'between', 'through', 'against', 'nothing', 'problem', 'program',
  'service', 'balance', 'control', 'monitor', 'contest', 'college', 'student', 'teacher', 'project', 'running',
  'driving', 'passing', 'waiting', 'turning', 'growing', 'falling', 'holding', 'playing', 'working', 'reading',
];

/**
 * Generates a long lowercase space-separated string of common English words.
 * Default 520 words (~3000 chars) is far more than anyone can type in 2 minutes.
 */
export function generateRoundText(wordCount = 520) {
  const words = [];
  let prev = '';
  for (let i = 0; i < wordCount; i++) {
    let pick = COMMON_WORDS[Math.floor(Math.random() * COMMON_WORDS.length)];
    if (pick === prev) {
      pick = COMMON_WORDS[(COMMON_WORDS.indexOf(pick) + 7) % COMMON_WORDS.length];
    }
    words.push(pick);
    prev = pick;
  }
  return words.join(' ');
}
