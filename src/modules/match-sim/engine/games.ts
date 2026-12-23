/** Every game the simulator can play. Add a new season's game pack here. */
import type { GamePack } from './pack.ts'
import { rebuilt } from './rebuilt.ts'

export const GAMES: GamePack[] = [rebuilt]
export const currentGame = GAMES[0]
