export interface ChoiceQuestion {
  prompt: string
  options: string[]
  correctIndex: number
  note?: string
}

export interface MemoryRound {
  shown: string[]
  prompt: string
  options: string[]
  correctIndex: number
}

export interface OrderRound {
  label: string
  order: string[]
}

export const TEAM_COLOURS: ChoiceQuestion[] = [
  { prompt: 'Papaya', options: ['McLaren', 'Ferrari', 'Williams', 'Alpine'], correctIndex: 0 },
  { prompt: 'The Prancing Horse', options: ['Ferrari', 'Mercedes', 'Red Bull', 'Haas'], correctIndex: 0 },
  { prompt: 'British racing green, in current F1', options: ['Aston Martin', 'Williams', 'Mercedes', 'Kick Sauber'], correctIndex: 0 },
  { prompt: 'Dark blue with a yellow bull', options: ['Red Bull', 'Williams', 'Alpine', 'Racing Bulls'], correctIndex: 0 },
  { prompt: 'Silver arrows, historically', options: ['Mercedes', 'Haas', 'Williams', 'McLaren'], correctIndex: 0 },
  { prompt: 'Blue and white, Grove', options: ['Williams', 'Alpine', 'Mercedes', 'Aston Martin'], correctIndex: 0 },
  { prompt: 'The pink Mercedes years belonged to which team name?', options: ['Racing Point', 'Lotus', 'Minardi', 'Toro Rosso'], correctIndex: 0 },
  { prompt: 'A red bull on a yellow background is which series\' feeder brand?', options: ['Racing Bulls', 'Prema', 'ART', 'Campos'], correctIndex: 0 },
]

export const POINTS_HAUL: ChoiceQuestion[] = [
  { prompt: 'Points for a Grand Prix win', options: ['25', '18', '10', '8'], correctIndex: 0 },
  { prompt: 'Points for second place', options: ['18', '15', '12', '20'], correctIndex: 0 },
  { prompt: 'Points for tenth place', options: ['1', '2', '0', '4'], correctIndex: 0 },
  { prompt: 'The fastest-lap bonus, if you finish in the top ten', options: ['1', '2', '5', '0'], correctIndex: 0 },
  { prompt: 'Points for winning a sprint', options: ['8', '25', '12', '3'], correctIndex: 0 },
  { prompt: 'Points awarded just for taking pole', options: ['0', '1', '3', '5'], correctIndex: 0 },
  { prompt: 'Points for eighth in a Grand Prix', options: ['4', '6', '2', '8'], correctIndex: 0 },
  { prompt: 'A win plus the fastest lap, from the front, is worth', options: ['26', '25', '27', '30'], correctIndex: 0 },
]

export const RADIO_CHECK: ChoiceQuestion[] = [
  { prompt: '"Box, box."', options: ['Pit this lap', 'Stay out', 'Push for a lap', 'Lift and coast'], correctIndex: 0 },
  { prompt: '"In-lap"', options: ['The lap you drive into the pits', 'The lap after the stop', 'A slow lap behind a car', 'The formation lap'], correctIndex: 0 },
  { prompt: '"Out-lap"', options: ['The lap leaving the pits', 'The lap you pit', 'A qualifying banker', 'The cooldown lap'], correctIndex: 0 },
  { prompt: '"Delta is positive"', options: ['You are slower than the target', 'You are faster than the target', 'You are leading the race', 'The gap is under a second'], correctIndex: 0 },
  { prompt: '"Plan B"', options: ['Switch to the other strategy', 'Retire the car', 'Give the place back', 'Stay on this compound'], correctIndex: 0 },
  { prompt: '"Give the position back"', options: ['Hand the place to the car behind', 'Pit immediately', 'Defend harder', 'Short-shift into the corner'], correctIndex: 0 },
]

export const TYRE_CALL: ChoiceQuestion[] = [
  { prompt: 'Standing water and heavy rain', options: ['Full wet', 'Intermediate', 'Soft', 'Hard'], correctIndex: 0 },
  { prompt: 'A damp track that is drying, no standing water', options: ['Intermediate', 'Full wet', 'Hard', 'Soft'], correctIndex: 0 },
  { prompt: 'One flying lap in qualifying', options: ['Soft', 'Hard', 'Intermediate', 'Full wet'], correctIndex: 0 },
  { prompt: 'A long stint, and the target is to look after the tyres', options: ['Hard', 'Soft', 'Full wet', 'Intermediate'], correctIndex: 0 },
  { prompt: 'The track is bone dry and you need one short attack', options: ['Soft', 'Hard', 'Wet', 'Intermediate'], correctIndex: 0 },
  { prompt: 'Rain has stopped but the racing line is still greasy', options: ['Intermediate', 'Slick soft', 'Full wet', 'Hard'], correctIndex: 0 },
]

export const PENALTY_BOX: ChoiceQuestion[] = [
  { prompt: 'Leaving the track and gaining a lasting advantage', options: ['Give the place back, or a time penalty', 'Disqualification on the spot', 'No further action', 'A drive-through is automatic'], correctIndex: 0 },
  { prompt: 'Speeding in the pit lane', options: ['A time penalty', 'Points on the licence only', 'Started from the pit lane next race', 'The lap is deleted and nothing else'], correctIndex: 0 },
  { prompt: 'Ignoring blue flags for several corners', options: ['A penalty for the leader', 'A black flag is automatic', 'Usually a warning, then a penalty', 'Nothing — blues are advice'], correctIndex: 2 },
  { prompt: 'Causing a collision', options: ['A time penalty, or a grid drop', 'Always a race ban', 'Always no further action', 'Only a reprimand, never a penalty'], correctIndex: 0 },
  { prompt: 'An unsafe release into another car', options: ['A penalty for the releasing team', 'A penalty for the car that was hit', 'No further action', 'Both cars are disqualified'], correctIndex: 0 },
  { prompt: 'Three track-limits strikes in F1, in a session that uses the strike rule', options: ['A warning, then further offences are penalised', 'Instant disqualification', 'Nothing until five strikes', 'A drive-through on the first strike'], correctIndex: 0 },
]

export const CIRCUIT_CLUES: ChoiceQuestion[] = [
  { prompt: 'Tunnel, swimming pool and a harbour', options: ['Monaco', 'Singapore', 'Baku', 'Jeddah'], correctIndex: 0 },
  { prompt: 'A figure-of-eight layout', options: ['Suzuka', 'Monza', 'Silverstone', 'Spa'], correctIndex: 0 },
  { prompt: 'Eau Rouge and Raidillon', options: ['Spa-Francorchamps', 'Red Bull Ring', 'Hungaroring', 'Imola'], correctIndex: 0 },
  { prompt: 'The temple of speed, with very few real corners', options: ['Monza', 'Monaco', 'Singapore', 'Zandvoort'], correctIndex: 0 },
  { prompt: 'A night street race under a roof of lights', options: ['Singapore', 'Melbourne', 'Austin', 'Barcelona'], correctIndex: 0 },
  { prompt: 'The castle section, and a long flat-out run by the walls', options: ['Baku', 'Monaco', 'Miami', 'Las Vegas'], correctIndex: 0 },
  { prompt: 'Anti-clockwise, short, and sat in a natural bowl', options: ['Interlagos', 'Suzuka', 'Silverstone', 'Shanghai'], correctIndex: 0 },
  { prompt: 'The first sector copies Suzuka, in Texas', options: ['Circuit of the Americas', 'Indianapolis', 'Watkins Glen', 'Road America'], correctIndex: 0 },
]

export const TITLE_FIGHT: ChoiceQuestion[] = [
  { prompt: 'Level with Michael Schumacher on seven world titles', options: ['Lewis Hamilton', 'Sebastian Vettel', 'Alain Prost', 'Ayrton Senna'], correctIndex: 0 },
  { prompt: 'Won five world titles in the 1950s', options: ['Juan Manuel Fangio', 'Alberto Ascari', 'Giuseppe Farina', 'Stirling Moss'], correctIndex: 0 },
  { prompt: 'Won the first Formula 1 World Championship, in 1950', options: ['Giuseppe Farina', 'Juan Manuel Fangio', 'Alberto Ascari', 'Mike Hawthorn'], correctIndex: 0 },
  { prompt: 'Ayrton Senna\'s world titles', options: ['3', '2', '4', '5'], correctIndex: 0 },
  { prompt: 'Alain Prost\'s world titles', options: ['4', '3', '5', '7'], correctIndex: 0 },
  { prompt: 'Youngest Formula 1 world champion', options: ['Max Verstappen', 'Sebastian Vettel', 'Lewis Hamilton', 'Fernando Alonso'], correctIndex: 0 },
  { prompt: 'Four-time winner of the Indianapolis 500, alongside Al Unser and Rick Mears', options: ['A. J. Foyt', 'Mario Andretti', 'Helio Castroneves', 'Emerson Fittipaldi'], correctIndex: 0 },
]

export const QUALIFYING: ChoiceQuestion[] = [
  { prompt: 'Q1 eliminates the cars that fail to reach…', options: ['Q2', 'The grid', 'The points', 'Q3 only'], correctIndex: 0 },
  { prompt: 'How many cars usually go through from Q2 to Q3?', options: ['10', '15', '8', '12'], correctIndex: 0 },
  { prompt: 'A deleted lap for track limits means…', options: ['That lap time does not count', 'You start from the pit lane', 'You are excluded from the weekend', 'You keep the time but lose a place'], correctIndex: 0 },
  { prompt: 'Parc fermé after qualifying means the car…', options: ['Cannot be freely set up overnight', 'Must be repainted', 'Starts on wets', 'Is inspected only if it won'], correctIndex: 0 },
  { prompt: 'The driver on pole starts…', options: ['First', 'Second, on the racing line', 'Wherever the team chooses', 'From the pit lane'], correctIndex: 0 },
  { prompt: 'A red flag in qualifying…', options: ['Stops the session', 'Deletes every lap already set', 'Hands pole to the leader of the race', 'Is only a warning'], correctIndex: 0 },
]

export const CHOICE_BANKS = {
  'team-colours': TEAM_COLOURS,
  'points-haul': POINTS_HAUL,
  'radio-check': RADIO_CHECK,
  'tyre-call': TYRE_CALL,
  'penalty-box': PENALTY_BOX,
  'circuit-clues': CIRCUIT_CLUES,
  'title-fight': TITLE_FIGHT,
} as const

export const GRID_MEMORY: MemoryRound[] = [
  { shown: ['Norris', 'Piastri', 'Leclerc', 'Verstappen'], prompt: 'Who was on that grid sheet?', options: ['Leclerc', 'Hamilton', 'Russell', 'Alonso'], correctIndex: 0 },
  { shown: ['Palou', 'Kirkwood', 'O\'Ward', 'Newgarden'], prompt: 'Who was on that sheet?', options: ['Newgarden', 'Power', 'Dixon', 'Ericsson'], correctIndex: 0 },
  { shown: ['Monaco', 'Monza', 'Spa', 'Suzuka'], prompt: 'Which circuit was on the list?', options: ['Spa', 'Baku', 'Miami', 'Imola'], correctIndex: 0 },
  { shown: ['Soft', 'Medium', 'Hard'], prompt: 'Which compound was shown?', options: ['Medium', 'Wet', 'Intermediate', 'Prototype'], correctIndex: 0 },
  { shown: ['Box', 'Push', 'Delta', 'Hold'], prompt: 'Which radio call was on the card?', options: ['Delta', 'Plan C', 'Abort', 'Cool'], correctIndex: 0 },
]

export const FORMATION: OrderRound[] = [
  { label: 'Feature race', order: ['Norris', 'Verstappen', 'Leclerc', 'Russell'] },
  { label: 'Sprint', order: ['Piastri', 'Hamilton', 'Antonelli', 'Alonso'] },
  { label: 'IndyCar', order: ['Palou', 'Kirkwood', 'O\'Ward', 'Dixon'] },
  { label: 'Formula 2 feature', order: ['Câmara', 'Tsolov', 'Dunne', 'Mini'] },
  { label: 'Formula E', order: ['Wehrlein', 'Dennis', 'Evans', 'Rowland'] },
]
