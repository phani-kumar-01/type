const LONG_PASSAGES = {
  racing: [
    "Under the sodium glow of the expressway, every gear shift becomes a heartbeat. You lock your eyes past the apex, feeling the rear tires bite the damp asphalt as twin turbos spool in harmony. Behind you, headlights blur into streaks of amber and cyan, hunting every fraction of a second. Hold your rhythm on the straightaway, breathe before the hairpin, and let the nitro flame carve a clean line across the night. Speed is never just raw horsepower; it is calm focus under roaring pressure, turning split-second decisions into pure forward momentum toward the checkered gantry.",
    "Dawn breaks over the red canyon walls as engines crackle awake across the starting grid. Dust dances along the painted curbs while drivers tap the throttle, waiting for the fifth crimson light to vanish. When the green signal flashes, four machines erupt down the desert straightaway, tires singing against sun-baked tarmac. Drafting closely behind the leader cuts the wind resistance in half, filling your boost chamber for the decisive overtake before the steep switchback. Keep your hands steady, ignore the noise, and trust the line you practiced a thousand times.",
    "High above the treeline, frost coats the steel guardrails and cold air feeds the intercoolers like liquid fire. Every corner demands surgical precision, balancing momentum between painted ice strips and clear asphalt. A single rushed mistake costs precious velocity, sending sparks against the shoulder while rivals thunder past in the outer lane. Yet patience always wins on the mountain pass. Find your cadence, stack accurate strokes one after another, and watch the glowing finish banner rush through the swirling snow toward your hood.",
    "Rain hammers the aluminum container stacks along the midnight harbor while bridge lamps cast long golden ribbons over concrete. This circuit rewards fearless consistency more than reckless bursts of speed. Smooth acceleration out of the chicane keeps the chassis planted, and well-timed nitro bursts turn short gaps into commanding leads. The crowd on the overpass fades into a tunnel of light as you cross the steel truss deck, pushing past the final kilometer marker with nothing left between your tires and victory.",
    "Championship night arrives under towering floodlights and a roaring amphitheater of spectators. Across five kilometers of wide pro tarmac, every rival brings a custom tuned machine hungry for league points. The pace starts furious and never relents. Track every curve ahead, stay relaxed through long technical stretches, and save your cleanest surge for the sweeping final bend. As the checkered arch looms larger with every keystroke, you unleash the last drop of nitro and rocket past the timing beam at peak velocity."
  ],
  tech: [
    "Modern high-performance software feels remarkably like a tuned race car. Clean architecture strips away unnecessary drag, while tight feedback loops keep every interaction crisp and predictable. When frame times stay locked beneath sixteen milliseconds, the screen stops feeling like a pane of glass and turns into an extension of human reflex. Designers and engineers obsess over small details like input latency, smooth interpolation, and crisp typography because every millisecond shaved adds up to an unmistakable sense of craft that users feel the instant they touch the controls.",
    "Networks across the planet carry millions of packets every single second through glass fibers buried beneath oceans and mountain ranges. Routers inspect headers at blazing speed, choosing the cleanest lane toward their destination while adapting automatically when traffic spikes. Even a tiny improvement in compression or caching frees enormous bandwidth down the line. Whether powering a real-time multiplayer race or rendering live telemetry graphs, reliable systems combine disciplined engineering with graceful recovery whenever something unexpected interrupts the flow.",
    "Great interfaces guide attention without shouting. Contrast highlights what matters right now, spacing gives the eyes room to breathe, and motion explains where objects came from and where they are going next. When a typing stream scrolls smoothly down a wide viewport, players can read ahead effortlessly instead of hunting for the next word. Subtle audio feedback reinforces every keystroke with rhythmic clarity, turning plain text entry into an immersive, high-speed flow state where speed and accuracy climb together naturally."
  ],
  quotes: [
    "The secret of getting ahead is getting started, and the secret of staying ahead is keeping your rhythm when the road climbs steeply. Small consistent gains beat wild bursts every single time. Focus on the exact character in front of you, trust the peripheral view of what comes next, and let momentum carry your machine farther than impatience ever could. Mastery is not born in a single lucky sprint; it is forged lap by lap through calm repetition, sharp correction, and relentless curiosity.",
    "You never really know how fast you can travel until you stop fighting the machine and start listening to the track. Hesitation drains speed faster than wind resistance, while panic multiplies every tiny error into a full stall. Take a steady breath, keep your shoulders loose, and let accuracy lead velocity. When the mind clears and the hands move in quiet sync, difficult passages unfold effortlessly like an open highway stretching straight toward the horizon.",
    "Champions celebrate the finish line, yet they earn the trophy miles earlier in the quiet stretches when nobody is cheering. Every clean shift, every recovered typo, and every patient draft builds the margin that separates first place from the pack. Stay hungry for the next personal best, respect every rival sharing the asphalt, and enjoy the thrill of watching hard practice transform into pure speed beneath the lights."
  ],
};

function tokenize(str) {
  return str.replace(/\s+/g, ' ').trim().split(' ');
}

export function buildPassage(category = 'racing', targetWords = 80, customText = '') {
  if (category === 'custom' && customText.trim().length >= 10) {
    const cleaned = customText.replace(/\s+/g, ' ').trim();
    return cleaned;
  }

  const pool =
    category === 'all'
      ? [...LONG_PASSAGES.racing, ...LONG_PASSAGES.tech, ...LONG_PASSAGES.quotes]
      : LONG_PASSAGES[category] || LONG_PASSAGES.racing;

  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const words = [];
  let idx = 0;

  while (words.length < targetWords) {
    const chunk = tokenize(shuffled[idx % shuffled.length]);
    words.push(...chunk);
    idx++;
  }

  // Trim cleanly at sentence end or targetWords
  let result = words.slice(0, targetWords).join(' ');
  if (!/[.!?]$/.test(result)) {
    result = result.replace(/[,;:\s]+$/, '') + '.';
  }
  return result;
}
