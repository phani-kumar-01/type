const EASY_WORDS = [
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'it',
  'for', 'not', 'on', 'with', 'as', 'you', 'do', 'at', 'this', 'but',
  'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an',
  'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up',
  'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make',
  'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'your',
  'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look',
  'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two',
  'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want', 'give',
  'most', 'us', 'day', 'find', 'here', 'thing', 'many', 'long', 'very', 'still',
  'call', 'last', 'need', 'feel', 'try', 'ask', 'late', 'home', 'move', 'live',
  'hold', 'turn', 'hand', 'high', 'keep', 'next', 'open', 'seem', 'both', 'life',
  'walk', 'play', 'run', 'read', 'near', 'city', 'tree', 'road', 'fast', 'slow',
  'cool', 'warm', 'dark', 'blue', 'gold', 'star', 'moon', 'rain', 'wind', 'fire',
  'snow', 'lake', 'hill', 'park', 'book', 'desk', 'lamp', 'note', 'page', 'word',
  'line', 'type', 'keys', 'code', 'data', 'list', 'plan', 'goal', 'team', 'race',
  'lap', 'gear', 'fuel', 'grip', 'apex', 'grid', 'flag', 'best', 'pace', 'jump',
  'step', 'calm', 'sure', 'true', 'real', 'left', 'down', 'side', 'each', 'much',
  'form', 'part', 'place', 'world', 'small', 'large', 'great', 'early', 'young',
];

const MEDIUM_WORDS = [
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
  'circuit', 'velocity', 'pressure', 'throttle', 'precision', 'rhythm', 'horizon', 'dynamic', 'pattern', 'session',
];

const SEMI_SENTENCES = [
  'Stay calm on the straight, then brake cleanly before the apex.',
  'Consistent rhythm always beats frantic bursts of speed over a full race.',
  'Keep your eyes two words ahead so your fingers never hesitate.',
  'Every accurate keystroke builds momentum and protects your racing line.',
  'Smooth inputs through each corner carry far more speed onto the next lap.',
  'Focus on clean accuracy first, because mistakes cost twice as much time.',
  'A steady driver closes the gap when the pace starts to climb.',
  'Read the full phrase before you type it, and let the letters flow together.',
  'Small delays add up quickly across a long heat with five cars on track.',
  'Confidence comes from control, not from rushing every single word.',
  'Watch the rhythm of the cursor and keep your shoulders relaxed at speed.',
  'The best lap times happen when typing feels effortless and sharp.',
  'Hold your focus down the final stretch and finish every word cleanly.',
  'Precision separates the qualifiers from the drivers who stall at the line.',
];

const FINAL_CS_SENTENCES = [
  'A binary search cuts the search space in half at every step, achieving logarithmic time complexity.',
  'Hash tables provide constant average-time lookup by mapping keys to bucket indices with a hash function.',
  'A deadlock occurs when two or more threads wait indefinitely for resources held by each other.',
  'Database indexes speed up read queries using balanced tree structures, at the cost of extra write overhead.',
  'The TCP protocol guarantees reliable, ordered delivery of packets using acknowledgments and retransmissions.',
  'Garbage collection automatically reclaims heap memory that is no longer reachable from live program references.',
  'Virtual memory lets each process operate in an isolated address space while paging unused blocks to disk.',
  'Dynamic programming avoids redundant computation by caching solutions to overlapping subproblems.',
  'A compiler translates high-level source code into machine instructions through lexical, syntax, and semantic phases.',
  'Event loops handle thousands of concurrent network connections using non-blocking input and output callbacks.',
  'Public-key cryptography enables secure communication over untrusted networks without sharing a secret key first.',
  'Caching frequently accessed data near the processor reduces latency and relieves pressure on slower main memory.',
  'Consistent hashing minimizes key redistribution when nodes join or leave a distributed storage cluster.',
  'Git stores repository history as a directed acyclic graph of immutable commit snapshots and tree objects.',
  'Load balancers distribute incoming traffic across healthy backend servers to improve availability and throughput.',
  'A race condition happens when program output depends on the unpredictable scheduling order of concurrent threads.',
  'Normalized database schemas reduce data redundancy and prevent update anomalies across related tables.',
  'Graph traversal algorithms like breadth-first search find shortest paths in unweighted networks reliably.',
  'Continuous integration runs automated builds and tests on every commit to catch regressions before deployment.',
  'Containers package applications with their runtime dependencies so services behave consistently across environments.',
  'Write-ahead logging ensures database durability by recording changes to disk before applying them in memory.',
  'Rate limiting protects backend services from traffic spikes by capping requests per client within a time window.',
  'TLS handshakes authenticate server identity with certificates and negotiate encrypted session keys for transport.',
  'Divide-and-conquer algorithms split a problem into independent parts, solve them recursively, and merge the results.',
];

const COMMON_WORDS = [...EASY_WORDS, ...MEDIUM_WORDS];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildWordStream(pool, wordCount) {
  const words = [];
  let prev = '';
  for (let i = 0; i < wordCount; i++) {
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick === prev) {
      pick = pool[(pool.indexOf(pick) + 7) % pool.length];
    }
    words.push(pick);
    prev = pick;
  }
  return words.join(' ');
}

function buildSentenceStream(sentences, minWords) {
  const out = [];
  let totalWords = 0;
  let lastSentence = '';

  while (totalWords < minWords) {
    const batch = shuffle(sentences);
    for (const s of batch) {
      if (s === lastSentence && batch.length > 1) continue;
      out.push(s);
      totalWords += s.split(' ').length;
      lastSentence = s;
      if (totalWords >= minWords) break;
    }
  }
  return out.join(' ');
}

/**
 * Generates stage-appropriate race text.
 * - heat: easy common lowercase words (3-5 letters)
 * - sub: medium lowercase words (4-9 letters)
 * - semi: flowing racing/typing sentences with light punctuation
 * - rematch: crisp speed-sprint lowercase words (pure tie-breaker)
 * - final: real CS/tech sentences with realistic casing and punctuation
 */
export function generateRoundText(wordCount = 520, stageKey = 'heat') {
  switch (stageKey) {
    case 'final':
      return buildSentenceStream(FINAL_CS_SENTENCES, wordCount);
    case 'semi':
      return buildSentenceStream(SEMI_SENTENCES, wordCount);
    case 'sub':
      return buildWordStream(COMMON_WORDS, wordCount);
    case 'rematch':
      return buildWordStream(EASY_WORDS, wordCount);
    case 'heat':
    default:
      return buildWordStream(EASY_WORDS, wordCount);
  }
}
