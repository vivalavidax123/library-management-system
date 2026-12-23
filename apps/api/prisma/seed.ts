import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

interface BookSeedSpec {
  id: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  publishYear: number;
  language: string;
  callNumber: string;
  categoryId: string;
  coverColor: string;
  locationShelf: string;
  summary: string;
  copies: Array<{
    status: 'AVAILABLE' | 'CHECKED_OUT' | 'MAINTENANCE' | 'RETIRED';
    condition: 'NEW' | 'GOOD' | 'FAIR' | 'DAMAGED';
  }>;
}

const CATEGORIES = [
  {
    id: 'cat-cs',
    name: 'Computer Science',
    code: 'CS',
    description: 'Algorithms, distributed systems, software architecture, and computing theory.',
  },
  {
    id: 'cat-lit',
    name: 'Literature',
    code: 'LIT',
    description: 'World fiction, literary classics, essays, and contemporary narrative works.',
  },
  {
    id: 'cat-his',
    name: 'History',
    code: 'HIS',
    description: 'World civilizations, historical synthesis, geopolitics, and archival studies.',
  },
  {
    id: 'cat-phi',
    name: 'Philosophy',
    code: 'PHI',
    description: 'Ethics, epistemology, political philosophy, and classical thought.',
  },
  {
    id: 'cat-sci',
    name: 'Science & Nature',
    code: 'SCI',
    description: 'Physics, biology, cosmology, ecology, and scientific discovery.',
  },
  {
    id: 'cat-eco',
    name: 'Economics',
    code: 'ECO',
    description: 'Macroeconomics, institutional history, markets, and behavioral economics.',
  },
  {
    id: 'cat-art',
    name: 'Art & Design',
    code: 'ART',
    description: 'Typography, architecture, visual communication, and art history.',
  },
  {
    id: 'cat-psy',
    name: 'Psychology',
    code: 'PSY',
    description: 'Cognitive science, decision-making, human development, and behavioral studies.',
  },
] as const;

/**
 * 32 curated books (4 per category) generating 88 physical barcoded copies (BC-0001..BC-0088).
 *
 * Key testing fixtures:
 * - book-03 ("Clean Architecture") & book-12 ("The Silk Roads"):
 *     EXACTLY 1 AVAILABLE copy — designed for 10-way concurrency race testing.
 * - book-09 ("Sapiens"):
 *     0 AVAILABLE copies (both CHECKED_OUT); Alice (pos 1) & Charlie (pos 2) are QUEUED.
 * - book-30 ("Thinking, Fast and Slow"):
 *     0 AVAILABLE copies (both CHECKED_OUT), 0 reservations — ready for fresh reservation testing.
 */
const BOOKS: BookSeedSpec[] = [
  // --- Computer Science (4) ---
  {
    id: 'book-01',
    isbn: '978-1-4493-7332-0',
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    publisher: "O'Reilly Media",
    publishYear: 2017,
    language: 'English',
    callNumber: 'QA76.9.D3 K54',
    categoryId: 'cat-cs',
    coverColor: '#1B4332',
    locationShelf: 'A1-01',
    summary:
      'A foundational guide to the principles behind reliable, scalable, and maintainable distributed data systems, storage engines, replication, and stream processing.',
    copies: [
      { status: 'CHECKED_OUT', condition: 'GOOD' }, // BC-0001 -> Alice active loan
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0002
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0003
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0004
    ],
  },
  {
    id: 'book-02',
    isbn: '978-0-262-04630-5',
    title: 'Introduction to Algorithms',
    author: 'Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein',
    publisher: 'MIT Press',
    publishYear: 2022,
    language: 'English',
    callNumber: 'QA76.6 I58',
    categoryId: 'cat-cs',
    coverColor: '#264653',
    locationShelf: 'A1-02',
    summary:
      'Comprehensive reference covering data structures, graph algorithms, dynamic programming, amortized analysis, and NP-completeness with rigorous proofs.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0005
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0006
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0007
    ],
  },
  {
    id: 'book-03',
    isbn: '978-0-13-449416-6',
    title: 'Clean Architecture: A Craftsman Guide to Software Structure',
    author: 'Robert C. Martin',
    publisher: 'Pearson',
    publishYear: 2017,
    language: 'English',
    callNumber: 'QA76.758 M37',
    categoryId: 'cat-cs',
    coverColor: '#2D4739',
    locationShelf: 'A1-03',
    summary:
      'Explores universal rules of software architecture, component boundaries, dependency inversion, and maintainable system decomposition across paradigms.',
    // CONCURRENCY TEST FIXTURE: Exactly 1 AVAILABLE copy (BC-0008)
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0008 (last available copy)
      { status: 'MAINTENANCE', condition: 'DAMAGED' }, // BC-0009
    ],
  },
  {
    id: 'book-04',
    isbn: '978-0-262-51087-5',
    title: 'Structure and Interpretation of Computer Programs',
    author: 'Harold Abelson, Gerald Jay Sussman',
    publisher: 'MIT Press',
    publishYear: 1996,
    language: 'English',
    callNumber: 'QA76.6 A25',
    categoryId: 'cat-cs',
    coverColor: '#3D405B',
    locationShelf: 'A1-04',
    summary:
      'Classic text examining abstraction, metalinguistic design, state, concurrency, and interpreters through functional programming principles.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0010 (Bob's returned past loan)
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0011
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0012
    ],
  },

  // --- Literature (4) ---
  {
    id: 'book-05',
    isbn: '978-0-06-088328-7',
    title: 'One Hundred Years of Solitude',
    author: 'Gabriel García Márquez',
    publisher: 'Harper Perennial',
    publishYear: 2006,
    language: 'English',
    callNumber: 'PQ8180.17 A73',
    categoryId: 'cat-lit',
    coverColor: '#6B3A2E',
    locationShelf: 'B2-01',
    summary:
      'The multi-generational chronicle of the Buendía family in the mythical town of Macondo, weaving history, memory, and magical realism.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0013
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0014
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0015
    ],
  },
  {
    id: 'book-06',
    isbn: '978-0-15-645380-6',
    title: 'Invisible Cities',
    author: 'Italo Calvino',
    publisher: 'Mariner Books',
    publishYear: 1974,
    language: 'English',
    callNumber: 'PQ4809 A45',
    categoryId: 'cat-lit',
    coverColor: '#1E3A5F',
    locationShelf: 'B2-02',
    summary:
      'Poetic dialogues between Marco Polo and Kublai Khan conjuring fifty-five imagined cities that reflect memory, desire, architecture, and time.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0016
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0017
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0018
    ],
  },
  {
    id: 'book-07',
    isbn: '978-0-14-303943-3',
    title: 'The Remains of the Day',
    author: 'Kazuo Ishiguro',
    publisher: 'Vintage International',
    publishYear: 1990,
    language: 'English',
    callNumber: 'PR6059 S5',
    categoryId: 'cat-lit',
    coverColor: '#4A3F35',
    locationShelf: 'B2-03',
    summary:
      'An English butler reflects on duty, dignity, and quiet regret during a post-war motoring journey across the countryside.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0019
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0020
      { status: 'RETIRED', condition: 'DAMAGED' }, // BC-0021
    ],
  },
  {
    id: 'book-08',
    isbn: '978-0-8021-3030-3',
    title: 'Ficciones',
    author: 'Jorge Luis Borges',
    publisher: 'Grove Press',
    publishYear: 1962,
    language: 'English',
    callNumber: 'PQ7797 B635',
    categoryId: 'cat-lit',
    coverColor: '#5C3D2E',
    locationShelf: 'B2-04',
    summary:
      'Seventeen labyrinthine short stories featuring infinite libraries, bifurcating timelines, mirrors, and philosophical puzzles.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0022
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0023
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0024
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0025
    ],
  },

  // --- History (4) ---
  {
    id: 'book-09',
    isbn: '978-0-06-231609-7',
    title: 'Sapiens: A Brief History of Humankind',
    author: 'Yuval Noah Harari',
    publisher: 'Harper',
    publishYear: 2015,
    language: 'English',
    callNumber: 'CB113 H37',
    categoryId: 'cat-his',
    coverColor: '#7A3E2D',
    locationShelf: 'C1-01',
    summary:
      'Sweeping synthesis tracing how cognitive, agricultural, and scientific revolutions shaped human societies, myths, empires, and institutions.',
    // RESERVATION QUEUE FIXTURE: 0 AVAILABLE copies (both CHECKED_OUT), Alice pos 1, Charlie pos 2
    copies: [
      { status: 'CHECKED_OUT', condition: 'GOOD' }, // BC-0026 -> Bob OVERDUE loan
      { status: 'CHECKED_OUT', condition: 'GOOD' }, // BC-0027 -> Librarian ACTIVE loan
    ],
  },
  {
    id: 'book-10',
    isbn: '978-0-393-31755-8',
    title: 'Guns, Germs, and Steel',
    author: 'Jared Diamond',
    publisher: 'W. W. Norton & Company',
    publishYear: 1999,
    language: 'English',
    callNumber: 'HM206 D48',
    categoryId: 'cat-his',
    coverColor: '#5B4B3A',
    locationShelf: 'C1-02',
    summary:
      'Examines geographic, ecological, and biogeographical forces behind the divergent trajectories of human societies across continents.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0028
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0029
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0030
    ],
  },
  {
    id: 'book-11',
    isbn: '978-1-63149-610-3',
    title: 'SPQR: A History of Ancient Rome',
    author: 'Mary Beard',
    publisher: 'Liveright',
    publishYear: 2015,
    language: 'English',
    callNumber: 'DG209 B43',
    categoryId: 'cat-his',
    coverColor: '#6D2E46',
    locationShelf: 'C1-03',
    summary:
      'A vivid re-examination of a thousand years of Roman history, citizenship, political institutions, and everyday life across the Mediterranean.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0031
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0032
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0033
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0034
    ],
  },
  {
    id: 'book-12',
    isbn: '978-1-101-91237-9',
    title: 'The Silk Roads: A New History of the World',
    author: 'Peter Frankopan',
    publisher: 'Vintage',
    publishYear: 2017,
    language: 'English',
    callNumber: 'DS329.4 F73',
    categoryId: 'cat-his',
    coverColor: '#8A5A2B',
    locationShelf: 'C1-04',
    summary:
      'Reorients global history around the overland trade corridors connecting East Asia, Central Asia, the Middle East, and Europe.',
    // CONCURRENCY TEST FIXTURE: Exactly 1 AVAILABLE copy (BC-0035)
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0035 (last available copy)
    ],
  },

  // --- Philosophy (4) ---
  {
    id: 'book-13',
    isbn: '978-0-8129-6825-5',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    publisher: 'Modern Library',
    publishYear: 2002,
    language: 'English',
    callNumber: 'B580 H39',
    categoryId: 'cat-phi',
    coverColor: '#354F52',
    locationShelf: 'D1-01',
    summary:
      'Private Stoic reflections written on campaign by the Roman emperor on resilience, self-discipline, mortality, and civic responsibility.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0036
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0037
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0038
    ],
  },
  {
    id: 'book-14',
    isbn: '978-0-674-00078-0',
    title: 'A Theory of Justice',
    author: 'John Rawls',
    publisher: 'Belknap Press',
    publishYear: 1999,
    language: 'English',
    callNumber: 'JC578 R38',
    categoryId: 'cat-phi',
    coverColor: '#2C3E50',
    locationShelf: 'D1-02',
    summary:
      'Landmark work in political philosophy introducing the original position, veil of ignorance, and justice as fairness.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0039
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0040
    ],
  },
  {
    id: 'book-15',
    isbn: '978-0-14-044949-5',
    title: 'Nicomachean Ethics',
    author: 'Aristotle',
    publisher: 'Penguin Classics',
    publishYear: 2004,
    language: 'English',
    callNumber: 'B430 A5',
    categoryId: 'cat-phi',
    coverColor: '#4B3B47',
    locationShelf: 'D1-03',
    summary:
      'Foundational inquiry into virtue, practical wisdom, friendship, and human flourishing (eudaimonia) in civic life.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0041
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0042
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0043
    ],
  },
  {
    id: 'book-16',
    isbn: '978-0-226-45812-0',
    title: 'The Structure of Scientific Revolutions',
    author: 'Thomas S. Kuhn',
    publisher: 'University of Chicago Press',
    publishYear: 2012,
    language: 'English',
    callNumber: 'Q175 K95',
    categoryId: 'cat-phi',
    coverColor: '#2F4858',
    locationShelf: 'D1-04',
    summary:
      'Influential philosophy of science monograph examining normal science, anomalies, crises, and paradigm shifts.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0044
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0045
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0046
    ],
  },

  // --- Science & Nature (4) ---
  {
    id: 'book-17',
    isbn: '978-0-553-38016-3',
    title: 'A Brief History of Time',
    author: 'Stephen Hawking',
    publisher: 'Bantam',
    publishYear: 1998,
    language: 'English',
    callNumber: 'QB981 H377',
    categoryId: 'cat-sci',
    coverColor: '#1D3557',
    locationShelf: 'E1-01',
    summary:
      'Accessible exploration of cosmology, spacetime, black holes, quantum mechanics, and the origin and fate of the universe.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0047
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0048
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0049
    ],
  },
  {
    id: 'book-18',
    isbn: '978-0-19-878860-7',
    title: 'The Selfish Gene',
    author: 'Richard Dawkins',
    publisher: 'Oxford University Press',
    publishYear: 2016,
    language: 'English',
    callNumber: 'QH437 D38',
    categoryId: 'cat-sci',
    coverColor: '#2D6A4F',
    locationShelf: 'E1-02',
    summary:
      'Presents the gene-centered view of evolution, explaining altruism, kin selection, evolutionary game theory, and cultural memes.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0050
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0051
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0052
    ],
  },
  {
    id: 'book-19',
    isbn: '978-0-345-53943-4',
    title: 'Cosmos',
    author: 'Carl Sagan',
    publisher: 'Ballantine Books',
    publishYear: 2013,
    language: 'English',
    callNumber: 'QB44.2 S235',
    categoryId: 'cat-sci',
    coverColor: '#1B263B',
    locationShelf: 'E1-03',
    summary:
      'Celebrates fifteen billion years of cosmic evolution alongside the history of astronomy, mathematics, and human curiosity.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0053
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0054
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0055
    ],
  },
  {
    id: 'book-20',
    isbn: '978-0-525-56031-9',
    title: 'Entangled Life: How Fungi Make Our Worlds',
    author: 'Merlin Sheldrake',
    publisher: 'Random House',
    publishYear: 2020,
    language: 'English',
    callNumber: 'QK603 S54',
    categoryId: 'cat-sci',
    coverColor: '#3A5A40',
    locationShelf: 'E1-04',
    summary:
      'Investigates mycorrhizal networks, fungal intelligence, decomposition, and symbiosis shaping terrestrial ecosystems.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0056
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0057
    ],
  },

  // --- Economics (4) ---
  {
    id: 'book-21',
    isbn: '978-0-307-71922-5',
    title: 'Why Nations Fail: The Origins of Power, Prosperity, and Poverty',
    author: 'Daron Acemoglu, James A. Robinson',
    publisher: 'Crown Business',
    publishYear: 2012,
    language: 'English',
    callNumber: 'HB74.P65 A28',
    categoryId: 'cat-eco',
    coverColor: '#7F4F24',
    locationShelf: 'F1-01',
    summary:
      'Compares inclusive versus extractive political and economic institutions across centuries to explain divergent national prosperity.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0058
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0059
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0060
    ],
  },
  {
    id: 'book-22',
    isbn: '978-0-674-97985-7',
    title: 'Capital in the Twenty-First Century',
    author: 'Thomas Piketty',
    publisher: 'Belknap Press',
    publishYear: 2017,
    language: 'English',
    callNumber: 'HB501 P436',
    categoryId: 'cat-eco',
    coverColor: '#582F0E',
    locationShelf: 'F1-02',
    summary:
      'Empirical study of wealth and income distribution over three centuries analyzing the relationship between return on capital and economic growth.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0061
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0062
    ],
  },
  {
    id: 'book-23',
    isbn: '978-0-393-35279-5',
    title: 'Misbehaving: The Making of Behavioral Economics',
    author: 'Richard H. Thaler',
    publisher: 'W. W. Norton & Company',
    publishYear: 2016,
    language: 'English',
    callNumber: 'HB74.P8 T49',
    categoryId: 'cat-eco',
    coverColor: '#415A77',
    locationShelf: 'F1-03',
    summary:
      'Chronicles how psychological realism reshaped economic models of mental accounting, loss aversion, fairness, and market anomalies.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0063
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0064
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0065
    ],
  },
  {
    id: 'book-24',
    isbn: '978-0-14-311526-7',
    title: 'The Ascent of Money: A Financial History of the World',
    author: 'Niall Ferguson',
    publisher: 'Penguin Books',
    publishYear: 2009,
    language: 'English',
    callNumber: 'HG171 F47',
    categoryId: 'cat-eco',
    coverColor: '#6C584C',
    locationShelf: 'F1-04',
    summary:
      'Traces the evolution of credit, bonds, joint-stock companies, insurance, and central banking from Renaissance Italy to modern markets.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0066
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0067
      { status: 'MAINTENANCE', condition: 'FAIR' }, // BC-0068
    ],
  },

  // --- Art & Design (4) ---
  {
    id: 'book-25',
    isbn: '978-0-465-05065-9',
    title: 'The Design of Everyday Things',
    author: 'Don Norman',
    publisher: 'Basic Books',
    publishYear: 2013,
    language: 'English',
    callNumber: 'TS171.4 N67',
    categoryId: 'cat-art',
    coverColor: '#9B2226',
    locationShelf: 'G1-01',
    summary:
      'Essential treatise on human-centered design, affordances, signifiers, conceptual models, feedback loops, and error-tolerant interfaces.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0069
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0070
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0071
    ],
  },
  {
    id: 'book-26',
    isbn: '978-0-88179-212-6',
    title: 'The Elements of Typographic Style',
    author: 'Robert Bringhurst',
    publisher: 'Hartley & Marks',
    publishYear: 2012,
    language: 'English',
    callNumber: 'Z246 B74',
    categoryId: 'cat-art',
    coverColor: '#2B2D42',
    locationShelf: 'G1-02',
    summary:
      'Authoritative handbook on letterforms, proportion, rhythm, page geometry, and historical typographic craft.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0072
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0073
    ],
  },
  {
    id: 'book-27',
    isbn: '978-0-14-013515-2',
    title: 'Ways of Seeing',
    author: 'John Berger',
    publisher: 'Penguin Classics',
    publishYear: 2008,
    language: 'English',
    callNumber: 'N7430.5 B4',
    categoryId: 'cat-art',
    coverColor: '#3D5A80',
    locationShelf: 'G1-03',
    summary:
      'Seven incisive visual essays questioning how photography, perspective, oil painting, and advertising shape cultural perception.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0074
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0075
      { status: 'AVAILABLE', condition: 'FAIR' }, // BC-0076
    ],
  },
  {
    id: 'book-28',
    isbn: '978-0-7148-3247-0',
    title: 'The Story of Art',
    author: 'E. H. Gombrich',
    publisher: 'Phaidon Press',
    publishYear: 1995,
    language: 'English',
    callNumber: 'N5300 G643',
    categoryId: 'cat-art',
    coverColor: '#6F4E37',
    locationShelf: 'G1-04',
    summary:
      'Acclaimed survey of artistic traditions from prehistoric cave paintings through Renaissance masters to modern experimental movements.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0077
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0078
    ],
  },

  // --- Psychology (4) ---
  {
    id: 'book-29',
    isbn: '978-0-06-133920-2',
    title: 'Flow: The Psychology of Optimal Experience',
    author: 'Mihaly Csikszentmihalyi',
    publisher: 'Harper Perennial',
    publishYear: 2008,
    language: 'English',
    callNumber: 'BF575.H27 C848',
    categoryId: 'cat-psy',
    coverColor: '#283618',
    locationShelf: 'H1-01',
    summary:
      'Investigates deep intrinsic absorption, skill-challenge equilibrium, and how structured attention fosters fulfillment and creativity.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0079
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0080
    ],
  },
  {
    id: 'book-30',
    isbn: '978-0-374-53355-7',
    title: 'Thinking, Fast and Slow',
    author: 'Daniel Kahneman',
    publisher: 'Farrar, Straus and Giroux',
    publishYear: 2013,
    language: 'English',
    callNumber: 'BF441 K238',
    categoryId: 'cat-psy',
    coverColor: '#1B4332',
    locationShelf: 'H1-02',
    summary:
      'Synthesizes decades of cognitive research on intuitive System 1 heuristics, deliberative System 2 reasoning, biases, and prospect theory.',
    // ZERO-AVAILABLE FIXTURE (no reservations yet — ideal for fresh reservation E2E test)
    copies: [
      { status: 'CHECKED_OUT', condition: 'GOOD' }, // BC-0081 -> Alice ACTIVE loan
      { status: 'CHECKED_OUT', condition: 'NEW' }, // BC-0082 -> Librarian ACTIVE loan
    ],
  },
  {
    id: 'book-31',
    isbn: '978-0-8070-1427-1',
    title: "Man's Search for Meaning",
    author: 'Viktor E. Frankl',
    publisher: 'Beacon Press',
    publishYear: 2006,
    language: 'English',
    callNumber: 'D805.G3 F723',
    categoryId: 'cat-psy',
    coverColor: '#4A4E69',
    locationShelf: 'H1-03',
    summary:
      'Memoir and introduction to logotherapy arguing that the primary human motivational force is the search for purpose even amidst adversity.',
    copies: [
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0083
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0084
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0085
    ],
  },
  {
    id: 'book-32',
    isbn: '978-0-7352-1129-2',
    title: 'Atomic Habits',
    author: 'James Clear',
    publisher: 'Avery',
    publishYear: 2018,
    language: 'English',
    callNumber: 'BF335 C54',
    categoryId: 'cat-psy',
    coverColor: '#344E41',
    locationShelf: 'H1-04',
    summary:
      'Practical framework grounded in behavioral psychology explaining cue-craving-response-reward loops and compounding marginal habit improvements.',
    copies: [
      { status: 'AVAILABLE', condition: 'NEW' }, // BC-0086
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0087
      { status: 'AVAILABLE', condition: 'GOOD' }, // BC-0088
    ],
  },
];

async function main() {
  console.info('Seeding Library Management System database...');

  // 1. Default LibraryPolicy
  await prisma.libraryPolicy.upsert({
    where: { id: 'default' },
    update: {
      maxConcurrentLoans: 5,
      loanPeriodDays: 14,
      maxRenewals: 2,
      renewalPeriodDays: 7,
      dailyOverdueFineCents: 50,
      maxUnpaidFineCents: 2000,
      reservationHoldDays: 3,
      blockLoanOnOverdue: true,
    },
    create: {
      id: 'default',
      maxConcurrentLoans: 5,
      loanPeriodDays: 14,
      maxRenewals: 2,
      renewalPeriodDays: 7,
      dailyOverdueFineCents: 50,
      maxUnpaidFineCents: 2000,
      reservationHoldDays: 3,
      blockLoanOnOverdue: true,
    },
  });

  // 2. Demo Users (bcrypt-hashed passwords)
  const [adminHash, librarianHash, readerHash] = await Promise.all([
    bcrypt.hash('Admin123!', 10),
    bcrypt.hash('Librarian123!', 10),
    bcrypt.hash('Reader123!', 10),
  ]);

  const users = [
    {
      id: 'user-admin',
      email: 'admin@library.local',
      cardNumber: 'ADM-0001',
      passwordHash: adminHash,
      fullName: 'Eleanor Vance',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
    {
      id: 'user-librarian',
      email: 'librarian@library.local',
      cardNumber: 'LIB-0001',
      passwordHash: librarianHash,
      fullName: 'Marcus Chen',
      role: 'LIBRARIAN',
      status: 'ACTIVE',
    },
    {
      id: 'user-alice',
      email: 'alice@reader.local',
      cardNumber: 'MEM-1001',
      passwordHash: readerHash,
      fullName: 'Alice Lin',
      role: 'MEMBER',
      status: 'ACTIVE',
    },
    {
      id: 'user-bob',
      email: 'bob@reader.local',
      cardNumber: 'MEM-1002',
      passwordHash: readerHash,
      fullName: 'Bob Patel',
      role: 'MEMBER',
      status: 'ACTIVE',
    },
    {
      id: 'user-charlie',
      email: 'charlie@reader.local',
      cardNumber: 'MEM-1003',
      passwordHash: readerHash,
      fullName: 'Charlie Rivera',
      role: 'MEMBER',
      status: 'ACTIVE',
    },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { email: user.email },
      update: {
        fullName: user.fullName,
        role: user.role,
        status: user.status,
      },
      create: user,
    });
  }

  // 3. Categories
  for (const category of CATEGORIES) {
    await prisma.category.upsert({
      where: { code: category.code },
      update: {
        name: category.name,
        description: category.description,
      },
      create: category,
    });
  }

  // 4. Books & Barcoded BookCopies (BC-0001 .. BC-0088)
  let barcodeSeq = 1;
  const copyIdByBarcode = new Map<string, string>();

  for (const book of BOOKS) {
    await prisma.book.upsert({
      where: { isbn: book.isbn },
      update: {
        title: book.title,
        author: book.author,
        publisher: book.publisher,
        publishYear: book.publishYear,
        language: book.language,
        callNumber: book.callNumber,
        categoryId: book.categoryId,
        coverColor: book.coverColor,
        summary: book.summary,
        locationShelf: book.locationShelf,
      },
      create: {
        id: book.id,
        isbn: book.isbn,
        title: book.title,
        author: book.author,
        publisher: book.publisher,
        publishYear: book.publishYear,
        language: book.language,
        callNumber: book.callNumber,
        categoryId: book.categoryId,
        coverColor: book.coverColor,
        summary: book.summary,
        locationShelf: book.locationShelf,
      },
    });

    for (const copySpec of book.copies) {
      const barcode = `BC-${String(barcodeSeq).padStart(4, '0')}`;
      const copyId = `copy-${String(barcodeSeq).padStart(4, '0')}`;
      barcodeSeq += 1;

      await prisma.bookCopy.upsert({
        where: { barcode },
        update: {
          bookId: book.id,
          status: copySpec.status,
          condition: copySpec.condition,
        },
        create: {
          id: copyId,
          bookId: book.id,
          barcode,
          status: copySpec.status,
          condition: copySpec.condition,
          version: 1,
          acquiredAt: daysAgo(120 - (barcodeSeq % 90)),
        },
      });
      copyIdByBarcode.set(barcode, copyId);
    }
  }

  // 5. Active, Overdue & Historical Loans
  const loans = [
    // Alice: 2 active loans (book-01 BC-0001, book-30 BC-0081)
    {
      id: 'loan-alice-active-01',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0001')!,
      status: 'ACTIVE',
      borrowedAt: daysAgo(5),
      dueAt: daysFromNow(9),
      returnedAt: null,
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-alice-active-02',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0081')!,
      status: 'ACTIVE',
      borrowedAt: daysAgo(16),
      dueAt: daysFromNow(5),
      returnedAt: null,
      renewalCount: 1,
      processedById: 'user-librarian',
    },
    // Bob: 1 overdue loan (book-09 BC-0026)
    {
      id: 'loan-bob-overdue-01',
      userId: 'user-bob',
      copyId: copyIdByBarcode.get('BC-0026')!,
      status: 'OVERDUE',
      borrowedAt: daysAgo(22),
      dueAt: daysAgo(8),
      returnedAt: null,
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    // Librarian: 2 active loans backing the remaining copies of zero-available books (book-09, book-30)
    {
      id: 'loan-librarian-active-01',
      userId: 'user-librarian',
      copyId: copyIdByBarcode.get('BC-0027')!,
      status: 'ACTIVE',
      borrowedAt: daysAgo(4),
      dueAt: daysFromNow(10),
      returnedAt: null,
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-librarian-active-02',
      userId: 'user-librarian',
      copyId: copyIdByBarcode.get('BC-0082')!,
      status: 'ACTIVE',
      borrowedAt: daysAgo(3),
      dueAt: daysFromNow(11),
      returnedAt: null,
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    // Bob: 1 past returned overdue loan (incurred unpaid fine)
    {
      id: 'loan-bob-returned-01',
      userId: 'user-bob',
      copyId: copyIdByBarcode.get('BC-0010')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(25),
      dueAt: daysAgo(11),
      returnedAt: daysAgo(5),
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    // Historical returned loans across past 28 days for analytics charts & reading history
    {
      id: 'loan-hist-01',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0013')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(26),
      dueAt: daysAgo(12),
      returnedAt: daysAgo(14),
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-hist-02',
      userId: 'user-charlie',
      copyId: copyIdByBarcode.get('BC-0005')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(23),
      dueAt: daysAgo(9),
      returnedAt: daysAgo(11),
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-hist-03',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0069')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(20),
      dueAt: daysAgo(6),
      returnedAt: daysAgo(8),
      renewalCount: 0,
      processedById: null,
    },
    {
      id: 'loan-hist-04',
      userId: 'user-charlie',
      copyId: copyIdByBarcode.get('BC-0047')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(18),
      dueAt: daysAgo(4),
      returnedAt: daysAgo(6),
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-hist-05',
      userId: 'user-bob',
      copyId: copyIdByBarcode.get('BC-0058')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(15),
      dueAt: daysAgo(1),
      returnedAt: daysAgo(3),
      renewalCount: 0,
      processedById: 'user-librarian',
    },
    {
      id: 'loan-hist-06',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0036')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(12),
      dueAt: daysFromNow(2),
      returnedAt: daysAgo(2),
      renewalCount: 0,
      processedById: null,
    },
    {
      id: 'loan-hist-07',
      userId: 'user-charlie',
      copyId: copyIdByBarcode.get('BC-0086')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(10),
      dueAt: daysFromNow(4),
      returnedAt: daysAgo(1),
      renewalCount: 0,
      processedById: null,
    },
    {
      id: 'loan-hist-08',
      userId: 'user-alice',
      copyId: copyIdByBarcode.get('BC-0002')!,
      status: 'RETURNED',
      borrowedAt: daysAgo(28),
      dueAt: daysAgo(14),
      returnedAt: daysAgo(12), // 2 days overdue, paid fine below
      renewalCount: 0,
      processedById: 'user-librarian',
    },
  ];

  for (const loan of loans) {
    await prisma.loan.upsert({
      where: { id: loan.id },
      update: {
        status: loan.status,
        dueAt: loan.dueAt,
        returnedAt: loan.returnedAt,
        renewalCount: loan.renewalCount,
      },
      create: loan,
    });
  }

  // 6. Reservations (Alice pos 1 & Charlie pos 2 on book-09 "Sapiens")
  const reservations = [
    {
      id: 'res-alice-sapiens',
      userId: 'user-alice',
      bookId: 'book-09',
      assignedCopyId: null,
      status: 'QUEUED',
      queuePosition: 1,
      holdExpiresAt: null,
      createdAt: daysAgo(3),
    },
    {
      id: 'res-charlie-sapiens',
      userId: 'user-charlie',
      bookId: 'book-09',
      assignedCopyId: null,
      status: 'QUEUED',
      queuePosition: 2,
      holdExpiresAt: null,
      createdAt: daysAgo(2),
    },
  ];

  for (const res of reservations) {
    await prisma.reservation.upsert({
      where: { id: res.id },
      update: {
        status: res.status,
        queuePosition: res.queuePosition,
        assignedCopyId: res.assignedCopyId,
        holdExpiresAt: res.holdExpiresAt,
      },
      create: res,
    });
  }

  // 7. Fines (Bob: 1 UNPAID fine; Alice: 1 historical PAID fine)
  const fines = [
    {
      id: 'fine-bob-unpaid-01',
      userId: 'user-bob',
      loanId: 'loan-bob-returned-01',
      amountCents: 300, // 6 days * $0.50/day
      reason: 'OVERDUE',
      status: 'UNPAID',
      waivedById: null,
      waiveReason: null,
      paidAt: null,
      createdAt: daysAgo(5),
    },
    {
      id: 'fine-alice-paid-01',
      userId: 'user-alice',
      loanId: 'loan-hist-08',
      amountCents: 100, // 2 days * $0.50/day
      reason: 'OVERDUE',
      status: 'PAID',
      waivedById: null,
      waiveReason: null,
      paidAt: daysAgo(11),
      createdAt: daysAgo(12),
    },
  ];

  for (const fine of fines) {
    await prisma.fine.upsert({
      where: { id: fine.id },
      update: {
        amountCents: fine.amountCents,
        status: fine.status,
        paidAt: fine.paidAt,
      },
      create: fine,
    });
  }

  // 8. Favorites (Alice: 3 favorites)
  const favorites = [
    { id: 'fav-alice-01', userId: 'user-alice', bookId: 'book-01' },
    { id: 'fav-alice-02', userId: 'user-alice', bookId: 'book-05' },
    { id: 'fav-alice-03', userId: 'user-alice', bookId: 'book-25' },
  ];

  for (const fav of favorites) {
    await prisma.favorite.upsert({
      where: { userId_bookId: { userId: fav.userId, bookId: fav.bookId } },
      update: {},
      create: fav,
    });
  }

  // 9. Initial Notifications
  const notifications = [
    {
      id: 'notif-alice-01',
      userId: 'user-alice',
      type: 'LOAN_CREATED',
      title: 'Loan Confirmed: Designing Data-Intensive Applications',
      content:
        'Copy BC-0001 has been checked out to your card (MEM-1001). Please return or renew before the due date.',
      isRead: false,
      createdAt: daysAgo(5),
    },
    {
      id: 'notif-alice-02',
      userId: 'user-alice',
      type: 'SYSTEM',
      title: 'Reservation Confirmed (#1 in Queue)',
      content:
        'You are #1 in the waitlist for "Sapiens: A Brief History of Humankind". We will notify you as soon as a copy is returned.',
      isRead: false,
      createdAt: daysAgo(3),
    },
    {
      id: 'notif-bob-01',
      userId: 'user-bob',
      type: 'OVERDUE_ALERT',
      title: 'Overdue Notice: Sapiens (BC-0026)',
      content:
        'Your loan for "Sapiens: A Brief History of Humankind" is 8 days overdue. Daily overdue fines accrue at $0.50/day until returned.',
      isRead: false,
      createdAt: daysAgo(1),
    },
    {
      id: 'notif-bob-02',
      userId: 'user-bob',
      type: 'FINE_ASSESSED',
      title: 'Unpaid Overdue Fine: $3.00',
      content:
        'An overdue fine of $3.00 was assessed for the late return of "Structure and Interpretation of Computer Programs" (BC-0010).',
      isRead: false,
      createdAt: daysAgo(5),
    },
    {
      id: 'notif-charlie-01',
      userId: 'user-charlie',
      type: 'SYSTEM',
      title: 'Reservation Confirmed (#2 in Queue)',
      content:
        'You are #2 in the waitlist for "Sapiens: A Brief History of Humankind". We will notify you when it reaches the hold shelf.',
      isRead: false,
      createdAt: daysAgo(2),
    },
  ];

  for (const notif of notifications) {
    await prisma.notification.upsert({
      where: { id: notif.id },
      update: {
        title: notif.title,
        content: notif.content,
      },
      create: notif,
    });
  }

  // 10. Initial Audit Logs
  const auditLogs = [
    {
      id: 'audit-seed-01',
      actorId: 'user-admin',
      action: 'POLICY_UPDATED',
      targetType: 'LibraryPolicy',
      targetId: 'default',
      metadataJson: JSON.stringify({
        note: 'Initial library circulation policy configured',
        maxConcurrentLoans: 5,
        loanPeriodDays: 14,
        dailyOverdueFineCents: 50,
      }),
      createdAt: daysAgo(30),
    },
    {
      id: 'audit-seed-02',
      actorId: 'user-librarian',
      action: 'LOAN_CHECKOUT',
      targetType: 'Loan',
      targetId: 'loan-alice-active-01',
      metadataJson: JSON.stringify({
        memberCardNumber: 'MEM-1001',
        barcode: 'BC-0001',
        bookId: 'book-01',
      }),
      createdAt: daysAgo(5),
    },
    {
      id: 'audit-seed-03',
      actorId: 'user-librarian',
      action: 'LOAN_RETURNED',
      targetType: 'Loan',
      targetId: 'loan-bob-returned-01',
      metadataJson: JSON.stringify({
        memberCardNumber: 'MEM-1002',
        barcode: 'BC-0010',
        overdueDays: 6,
        fineCents: 300,
      }),
      createdAt: daysAgo(5),
    },
    {
      id: 'audit-seed-04',
      actorId: 'user-alice',
      action: 'RESERVATION_CREATED',
      targetType: 'Reservation',
      targetId: 'res-alice-sapiens',
      metadataJson: JSON.stringify({
        bookId: 'book-09',
        queuePosition: 1,
      }),
      createdAt: daysAgo(3),
    },
    {
      id: 'audit-seed-05',
      actorId: 'user-charlie',
      action: 'RESERVATION_CREATED',
      targetType: 'Reservation',
      targetId: 'res-charlie-sapiens',
      metadataJson: JSON.stringify({
        bookId: 'book-09',
        queuePosition: 2,
      }),
      createdAt: daysAgo(2),
    },
  ];

  for (const entry of auditLogs) {
    await prisma.auditLog.upsert({
      where: { id: entry.id },
      update: {
        metadataJson: entry.metadataJson,
      },
      create: entry,
    });
  }

  const totalCopies = barcodeSeq - 1;
  console.info(
    `Seed complete: ${CATEGORIES.length} categories, ${BOOKS.length} books, ${totalCopies} copies, ${users.length} users, ${loans.length} loans, ${reservations.length} reservations, ${fines.length} fines.`,
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
