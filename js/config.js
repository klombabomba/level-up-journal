/* =====================================================================
 * Level Up — tunable configuration
 * ---------------------------------------------------------------------
 * Every number that shapes the game lives here. Most of them can also
 * be edited inside the app (XP table + Settings tabs); in-app edits are
 * saved to localStorage and override these defaults.
 * ===================================================================== */
window.LU = window.LU || {};

LU.CONFIG = {
  STORAGE_KEY: 'levelup.journal.v1',

  XP: {
    BASE_PER_HOUR: 40,          // XP for 1 hour of a difficulty-3 activity before bonuses
    DEFAULT_MINUTES: 30,        // used when an entry names an activity but no duration
    MAX_HOURS_PER_ACTIVITY: 10, // hard cap per activity per entry
    DIMINISH_AFTER_HOURS: 4,    // hours beyond this count at DIMINISH_FACTOR (anti-grind)
    DIMINISH_FACTOR: 0.5,
    JOURNAL_BONUS: 10,          // flat XP for the first entry of each day

    // index = 2026 difficulty rating 0..5
    DIFFICULTY_MULT: [0, 0.5, 0.75, 1.0, 1.3, 1.6],

    // index = personal "how hard does this feel for ME" 1..5 (index 0 unused)
    PERSONAL_MULT: [1, 0.85, 0.95, 1.0, 1.15, 1.3],

    // feeling words written next to an activity ("studying was hard")
    ENTRY_FEELING_MULT: { hard: 1.2, neutral: 1.0, easy: 0.9 },

    // Rarity bonus: the fewer sessions of a skill in the last N days, the bigger the bonus.
    RARITY_WINDOW_DAYS: 14,
    RARITY_RULES: [
      { maxSessions: 0, mult: 1.5, label: 'first time in 2 weeks' },
      { maxSessions: 2, mult: 1.25, label: 'rarely done' },
    ],
  },

  // XP needed to go from level L to L+1 = BASE * L^GROWTH
  LEVEL: { OVERALL_BASE: 100, TOPIC_BASE: 60, GROWTH: 1.35 },

  // Missing a journal day costs XP. Each extra day in a row costs more.
  PENALTY: {
    BASE_XP: 25,        // first missed day
    ESCALATION: 0.5,    // +50% of BASE_XP for every additional day in a row
    MAX_PER_DAY: 120,   // cap for a single day
    TOPIC_DECAY_XP: 8,  // every skill with XP also loses this much per missed day
  },

  // How the character reacts to missed days (when there is no entry today).
  CHARACTER: {
    SAD_AFTER_MISSED: 1,    // >= this many missed days in a row: lazy pose + sad face
    SLEEP_AFTER_MISSED: 3,  // >= this many: gives up and sleeps in bed
  },

  // Something you keep doing that has no skill yet (the AI lists these per entry) becomes a
  // skill of its own once it shows up on this many different days.
  NEW_SKILL: { MIN_DAYS: 3 },

  // Optional: override the default face of an animation, e.g. { studying: 'smile' }.
  // Each animation's own default face is set in js/sprite.js (ANIMS).
  POSE_DEFAULT_FACE: {},
};

/* ---------------------------------------------------------------------
 * Skills / XP table (defaults). Editable in the "XP table" tab.
 *
 * difficulty 0..5 = baseline "how hard is this in 2026".
 *   Physical rows are anchored to MET (energy cost) values from the
 *   2024 Adult Compendium of Physical Activities. Mental rows are
 *   estimates of sustained focus + how hard the habit is to stick with.
 *   They are starting points, not science — tune them.
 * feel 1..5 = how hard it feels for YOU (personal multiplier).
 * keywords: plain word = exact word match, "word*" = prefix match,
 *   multi-word phrases are allowed ("worked out").
 * pose: which animation the character plays after this activity (see ANIMS
 *   in js/sprite.js; every default skill has its own animation + location).
 * ------------------------------------------------------------------- */
LU.DEFAULT_TOPICS = [
  { id: 'studying', name: 'Studying', difficulty: 5, feel: 3, pose: 'studying', tracked: true,
    basis: 'Long focus, delayed reward; hardest habit to keep',
    keywords: ['study', 'studied', 'studying', 'studies', 'revise*', 'revision', 'homework', 'exam', 'exams', 'lecture*', 'class', 'classes', 'flashcard*'] },
  { id: 'coding', name: 'Coding', difficulty: 5, feel: 3, pose: 'coding', tracked: true,
    basis: 'High cognitive load, deep focus',
    keywords: ['code', 'coded', 'coding', 'program*', 'debug*', 'leetcode', 'python', 'javascript', 'developed'] },
  { id: 'design3d', name: '3D Design', difficulty: 4, feel: 3, pose: 'design3d', tracked: true,
    basis: 'Technical + creative; steep tools',
    keywords: ['3d', 'blender', 'modeling', 'modelling', 'modeled', 'sculpt*', 'render*', 'maya', 'zbrush', 'cad'] },
  { id: 'drawing', name: 'Drawing', difficulty: 3, feel: 3, pose: 'drawing', tracked: true,
    basis: 'Creative focus, usually enjoyable',
    keywords: ['draw', 'drew', 'drawing', 'drawings', 'sketch*', 'paint*', 'illustrat*', 'doodl*', 'art'] },
  { id: 'running', name: 'Running', difficulty: 4, feel: 3, pose: 'running', tracked: true,
    basis: 'MET ~8-11 (2024 Compendium)',
    keywords: ['run', 'ran', 'running', 'runs', 'jog*', 'sprint*', 'marathon', '5k', '10k'] },
  { id: 'workout', name: 'Workout', difficulty: 4, feel: 3, pose: 'workout', tracked: true,
    basis: 'MET ~3.5-8 depending on intensity',
    keywords: ['gym', 'workout*', 'worked out', 'work out', 'working out', 'lift*', 'weights', 'push-up*', 'pushups', 'squat*', 'exercise*', 'trained', 'training', 'hiit', 'crossfit', 'calisthenics'] },
  { id: 'walking', name: 'Walking', difficulty: 2, feel: 3, pose: 'walking', tracked: false,
    basis: 'MET ~3-4',
    keywords: ['walk', 'walked', 'walking', 'hike', 'hiked', 'hiking', 'steps'] },
  { id: 'yoga', name: 'Yoga', difficulty: 2, feel: 3, pose: 'yoga', tracked: false,
    basis: 'MET ~2.5-3',
    keywords: ['yoga', 'stretch*', 'pilates', 'mobility'] },
  { id: 'reading', name: 'Reading', difficulty: 3, feel: 3, pose: 'reading', tracked: false,
    basis: 'Moderate focus; competes with screens',
    keywords: ['read', 'reading', 'book', 'books', 'novel', 'chapter*'] },
  { id: 'writing', name: 'Writing', difficulty: 4, feel: 3, pose: 'writing', tracked: false,
    basis: 'Blank-page effort, high focus',
    keywords: ['write', 'wrote', 'writing', 'essay*', 'blog*', 'article*'] },
  { id: 'languages', name: 'Languages', difficulty: 4, feel: 3, pose: 'languages', tracked: false,
    basis: 'Memorisation + daily consistency',
    keywords: ['duolingo', 'language*', 'vocab*', 'spanish', 'french', 'german', 'japanese', 'korean', 'chinese', 'arabic', 'italian'] },
  { id: 'music', name: 'Music', difficulty: 4, feel: 3, pose: 'music', tracked: false,
    basis: 'Deliberate practice, motor + focus',
    keywords: ['guitar', 'piano', 'drum*', 'violin', 'sing', 'sang', 'singing', 'music', 'ukulele'] },
  { id: 'meditation', name: 'Meditation', difficulty: 3, feel: 3, pose: 'meditation', tracked: false,
    basis: 'Physically easy, hard to stick with',
    keywords: ['meditat*', 'mindful*', 'breathwork'] },
  { id: 'work', name: 'Work', difficulty: 3, feel: 3, pose: 'work', tracked: false,
    basis: 'Necessary effort; usually external push',
    keywords: ['work', 'worked', 'job', 'shift', 'office', 'meeting*'] },
  { id: 'chores', name: 'Chores', difficulty: 2, feel: 3, pose: 'chores', tracked: false,
    basis: 'MET ~2.5-3.5',
    keywords: ['clean*', 'laundry', 'dishes', 'chores', 'tidy*', 'vacuum*'] },
  { id: 'cooking', name: 'Cooking', difficulty: 2, feel: 3, pose: 'cooking', tracked: false,
    basis: 'Light effort, practical',
    keywords: ['cook*', 'bake', 'baked', 'baking', 'meal prep'] },
  { id: 'sleep', name: 'Sleep', difficulty: 1, feel: 3, pose: 'sleep', tracked: false,
    basis: 'Rest counts - small XP',
    keywords: ['slept', 'sleep', 'nap', 'napped', 'naps'] },
  { id: 'leisure', name: 'Leisure', difficulty: 0, feel: 3, pose: 'leisure', tracked: false,
    basis: 'Zero effort: no XP (triggers lazy pose)',
    keywords: ['tv', 'netflix', 'youtube', 'tiktok', 'instagram', 'scroll*', 'gaming', 'video games', 'played games', 'binge*'] },
];

/* ---------------------------------------------------------------------
 * Running as the Android/iPhone app (Capacitor) or as a website?
 * The app carries its own copy of these files, so it has no server of
 * its own: the AI calls go to the hosted server instead.
 * ------------------------------------------------------------------- */
LU.NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
LU.SITE = 'https://level-up-journal.onrender.com';
LU.API_BASE = LU.NATIVE ? LU.SITE : '';
