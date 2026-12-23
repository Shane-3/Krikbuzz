/**
 * Two fictional sides. DESIGN.md requires that no team or player matches a real cricketer or
 * franchise, so the surnames are uncommon ones, chosen to avoid well-known players.
 */
export interface Team {
  name: string;
  /** Batting order. */
  players: readonly string[];
  /** Six bowlers, so 20 overs at no more than 4 each can always be shared out. */
  bowlers: readonly string[];
  /** Fields at the stumps, so takes every stumping. */
  keeper: string;
}

export const MARINERS: Team = {
  name: "Mariners",
  players: [
    "R. Vettath",
    "A. Pereira",
    "K. Mundkur",
    "T. Alvares",
    "J. Rebello",
    "N. Kamat",
    "D. Sequeira",
    "M. Fonseca",
    "P. Dhuri",
    "S. Kolhe",
    "V. Lotlikar",
  ],
  bowlers: ["N. Kamat", "D. Sequeira", "M. Fonseca", "P. Dhuri", "S. Kolhe", "V. Lotlikar"],
  keeper: "T. Alvares",
};

export const FALCONS: Team = {
  name: "Falcons",
  players: [
    "H. Ardhapure",
    "G. Chitnis",
    "O. Ekbote",
    "Y. Gadre",
    "L. Hingne",
    "B. Jathar",
    "C. Lele",
    "E. Mahajani",
    "I. Oturkar",
    "U. Sahasrabudhe",
    "W. Thosar",
  ],
  bowlers: ["B. Jathar", "C. Lele", "E. Mahajani", "I. Oturkar", "U. Sahasrabudhe", "W. Thosar"],
  keeper: "L. Hingne",
};
