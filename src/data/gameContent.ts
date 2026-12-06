export const GAMES = [
  {
    id: 'lights-out',
    title: 'Lights Out',
    description: 'Test your F1-style reaction time. Wait for the lights — then go!',
    emoji: '🚦',
    href: '/games/lights-out',
  },
  {
    id: 'pit-stop',
    title: 'Pit Stop Blitz',
    description: 'Tap as fast as you can in 10 seconds. How many wheel changes can you simulate?',
    emoji: '🔧',
    href: '/games/pit-stop',
  },
  {
    id: 'flag-sprint',
    title: 'Flag Sprint',
    description: 'Match the flag to the country. Ten quick-fire questions on the world calendar.',
    emoji: '🏁',
    href: '/games/flag-sprint',
  },
  {
    id: 'team-colours',
    title: 'Team Colours',
    description: 'Name the team from the colour. Papaya, silver, green and the rest.',
    emoji: '🎨',
    href: '/games/team-colours',
  },
  {
    id: 'points-haul',
    title: 'Points Haul',
    description: 'How many points is a win, a sprint, or a fastest lap? No calculator.',
    emoji: '🔢',
    href: '/games/points-haul',
  },
  {
    id: 'radio-check',
    title: 'Radio Check',
    description: 'Decode the pit wall. Box, delta, in-lap — what did they actually say?',
    emoji: '📻',
    href: '/games/radio-check',
  },
  {
    id: 'tyre-call',
    title: 'Tyre Call',
    description: 'The track is changing. Call the right compound before the window closes.',
    emoji: '🛞',
    href: '/games/tyre-call',
  },
  {
    id: 'penalty-box',
    title: 'Penalty Box',
    description: 'You are the stewards. Pick the penalty that fits the incident.',
    emoji: '🚩',
    href: '/games/penalty-box',
  },
  {
    id: 'circuit-clues',
    title: 'Circuit Clues',
    description: 'One clue, four circuits. Name the track before the formation lap.',
    emoji: '🗺️',
    href: '/games/circuit-clues',
  },
  {
    id: 'title-fight',
    title: 'Title Fight',
    description: 'Championship history, settled facts only. Who has the titles?',
    emoji: '🏆',
    href: '/games/title-fight',
  },
  {
    id: 'safety-car',
    title: 'Safety Car',
    description: 'Wait for the yellow boards, then react. Jump it and you get a penalty.',
    emoji: '🟡',
    href: '/games/safety-car',
  },
  {
    id: 'overtake-zone',
    title: 'Overtake Zone',
    description: 'A car is closing. Tap when it sits in the green window.',
    emoji: '💨',
    href: '/games/overtake-zone',
  },
  {
    id: 'grid-memory',
    title: 'Grid Memory',
    description: 'Glance at the grid, then pick who was actually on it.',
    emoji: '🧠',
    href: '/games/grid-memory',
  },
  {
    id: 'qualifying',
    title: 'Qualifying',
    description: 'Sudden death. One wrong answer and your lap is deleted.',
    emoji: '⏱️',
    href: '/games/qualifying',
  },
  {
    id: 'formation-lap',
    title: 'Formation Lap',
    description: 'Memorise the classification, then tap the finishers in order.',
    emoji: '📋',
    href: '/games/formation-lap',
  },
] as const

export type GameId = (typeof GAMES)[number]['id']

export interface GameListing {
  id: GameId
  title: string
  description: string
  /** Shown under the title once the game is open. */
  intro: string
  emoji: string
  enabled: boolean
}

export interface GamesContent {
  games: GameListing[]
  flagQuestions: FlagQuestion[]
  poll: { question: string; options: { id: string; label: string }[] }
}

const GAME_INTROS: Record<GameId, string> = {
  'lights-out':
    "Hit Start, wait for all five red lights to go out, then tap Go as fast as you can. Tap too early and it's a false start.",
  'pit-stop':
    'Tap the wheel button as fast as you can for 10 seconds. How many changes can your crew pull off?',
  'flag-sprint': 'Which country hosts this Grand Prix? Match the flag, no pit wall help.',
  'team-colours': 'Each clue is a colour or a nickname. Pick the team it belongs to.',
  'points-haul': 'Standard Formula 1 scoring. No phone, no table.',
  'radio-check': 'The engineer said it once. What does it mean?',
  'tyre-call': 'Read the conditions and call the compound.',
  'penalty-box': 'One incident, four options. What do the stewards give?',
  'circuit-clues': 'Name the circuit from a single clue.',
  'title-fight': 'History that is already in the record books.',
  'safety-car': 'The boards stay dark until the yellow comes out. Tap then, not before.',
  'overtake-zone': 'Five laps. Tap while the car is inside the green window.',
  'grid-memory': 'You get a few seconds with the sheet. Then it is gone.',
  'qualifying': 'Answer until you miss. How deep into the session do you get?',
  'formation-lap': 'Study the order, then rebuild it from first to last.',
}

export function defaultGamesContent(): GamesContent {
  return {
    games: GAMES.map((game) => ({
      id: game.id,
      title: game.title,
      description: game.description,
      intro: GAME_INTROS[game.id],
      emoji: game.emoji,
      enabled: true,
    })),
    flagQuestions: FLAG_QUESTIONS.map((q) => ({ ...q, options: [...q.options] })),
    poll: {
      question: FAN_POLL.question,
      options: FAN_POLL.options.map((o) => ({ id: o.id, label: o.label })),
    },
  }
}

function clip(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max)
}

function optionId(label: string, used: Set<string>): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'option'
  let id = base
  let n = 2
  while (used.has(id)) id = `${base}-${n++}`
  used.add(id)
  return id
}

/** Keeps the built-in catalog and drops anything that wouldn't play. */
export function sanitizeGamesContent(input: unknown): GamesContent {
  const fallback = defaultGamesContent()
  const raw = input && typeof input === 'object' ? (input as Partial<GamesContent>) : {}
  const incoming = Array.isArray(raw.games) ? raw.games : []

  const games = fallback.games.map((game) => {
    const match = incoming.find((g) => g && g.id === game.id)
    if (!match) return game
    return {
      id: game.id,
      title: clip(match.title, 80) || game.title,
      description: clip(match.description, 240) || game.description,
      intro: clip(match.intro, 400) || game.intro,
      emoji: clip(match.emoji, 8) || game.emoji,
      enabled: match.enabled !== false,
    }
  })

  const flagQuestions = (Array.isArray(raw.flagQuestions) ? raw.flagQuestions : [])
    .slice(0, 30)
    .flatMap((q): FlagQuestion[] => {
      if (!q || typeof q !== 'object') return []
      const code = clip(q.code, 3).toUpperCase()
      const country = clip(q.country, 60)
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => clip(o, 60)).filter(Boolean).slice(0, 4)
      const correctIndex = Number(q.correctIndex)
      if (!/^[A-Z]{2,3}$/.test(code) || !country || options.length < 2) return []
      if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) return []
      return [{ code, country, options, correctIndex }]
    })

  const pollRaw = raw.poll && typeof raw.poll === 'object' ? raw.poll : null
  const used = new Set<string>()
  const pollOptions: { id: string; label: string }[] = []
  for (const o of (Array.isArray(pollRaw?.options) ? pollRaw.options : []).slice(0, 6)) {
    if (!o || typeof o !== 'object') continue
    const label = clip(o.label, 80)
    if (!label) continue
    const given = String(o.id ?? '')
    const id = /^[a-z0-9-]{1,32}$/.test(given) && !used.has(given) ? given : optionId(label, used)
    used.add(id)
    pollOptions.push({ id, label })
  }
  const question = clip(pollRaw?.question, 200)

  return {
    games,
    flagQuestions: flagQuestions.length > 0 ? flagQuestions : fallback.flagQuestions,
    poll:
      question && pollOptions.length >= 2
        ? { question, options: pollOptions }
        : fallback.poll,
  }
}

/** Same key for the original question, so existing votes survive; a new question starts fresh. */
export function pollStorageKey(question: string): string {
  if (question === FAN_POLL.question) return FAN_POLL.storageKey
  const slug = question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  return `tfs-fan-poll-${slug || 'custom'}`
}

export interface FlagQuestion {
  code: string
  country: string
  options: string[]
  correctIndex: number
}

export const FLAG_QUESTIONS: FlagQuestion[] = [
  { code: 'GBR', country: 'United Kingdom', options: ['United Kingdom', 'France', 'Belgium', 'Netherlands'], correctIndex: 0 },
  { code: 'MCO', country: 'Monaco', options: ['Monaco', 'Italy', 'Spain', 'France'], correctIndex: 0 },
  { code: 'ITA', country: 'Italy', options: ['Italy', 'Austria', 'Hungary', 'Monaco'], correctIndex: 0 },
  { code: 'JPN', country: 'Japan', options: ['Japan', 'China', 'Singapore', 'Indonesia'], correctIndex: 0 },
  { code: 'USA', country: 'United States', options: ['United States', 'Canada', 'Mexico', 'Brazil'], correctIndex: 0 },
  { code: 'BRA', country: 'Brazil', options: ['Brazil', 'Argentina', 'Mexico', 'USA'], correctIndex: 0 },
  { code: 'AUS', country: 'Australia', options: ['Australia', 'New Zealand', 'Japan', 'Singapore'], correctIndex: 0 },
  { code: 'BEL', country: 'Belgium', options: ['Belgium', 'Netherlands', 'Germany', 'France'], correctIndex: 0 },
  { code: 'SGP', country: 'Singapore', options: ['Singapore', 'Malaysia', 'Indonesia', 'Thailand'], correctIndex: 0 },
  { code: 'QAT', country: 'Qatar', options: ['Qatar', 'Bahrain', 'UAE', 'Saudi Arabia'], correctIndex: 0 },
]

export const FAN_POLL = {
  question: 'Which series delivers the best wheel-to-wheel racing right now?',
  options: [
    { id: 'f1', label: 'Formula 1' },
    { id: 'indycar', label: 'IndyCar' },
    { id: 'fe', label: 'Formula E' },
    { id: 'feeder', label: 'Feeder Series (F2/F3)' },
  ],
  storageKey: 'tfs-fan-poll-series-2026',
} as const
