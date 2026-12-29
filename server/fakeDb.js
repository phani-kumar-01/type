import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const FAKE_DB_FILE = path.resolve(__dirname, '..', 'fake-db.json');

export const FAKE_STUDENTS = [
  { roll: '23CS001', name: 'Aarav Sharma' },
  { roll: '23CS002', name: 'Diya Sharma' },
  { roll: '23CS003', name: 'Rohan Reddy' },
  { roll: '23CS004', name: 'Meera Nair' },
  { roll: '23CS005', name: 'Kabir Patel' },
  { roll: '23CS006', name: 'Ananya Iyer' },
  { roll: '23CS007', name: 'Vikram Singh' },
  { roll: '23CS008', name: 'Sneha Verma' },
  { roll: '23CS009', name: 'Arjun Rao' },
  { roll: '23CS010', name: 'Priya Reddy' },
  { roll: '23CS011', name: 'Karthik Menon' },
  { roll: '23CS012', name: 'Ishita Gupta' },
  { roll: '23CS013', name: 'Dev Joshi' },
  { roll: '23CS014', name: 'Nisha Kulkarni' },
  { roll: '23CS015', name: 'Siddharth Das' },
  { roll: '23CS016', name: 'Tanya Kapoor' },
  { roll: '23CS017', name: 'Varun Nair' },
  { roll: '23CS018', name: 'Riya Chatterjee' },
  { roll: '23CS019', name: 'Aditya Deshmukh' },
  { roll: '23CS020', name: 'Kavya Sharma' },
];

export function loadFakeDbFile() {
  try {
    if (!fs.existsSync(FAKE_DB_FILE)) return null;
    const raw = fs.readFileSync(FAKE_DB_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveFakeDbFile(mem) {
  try {
    const payload = {
      students: [...mem.students.values()],
      players: [...mem.players.values()],
      rounds: [...mem.rounds.values()],
      heats: [...mem.heats.values()],
      heatPlayers: mem.heatPlayers,
      results: mem.results,
      nextRoundId: mem.nextRoundId,
      nextHeatId: mem.nextHeatId,
      nextResultId: mem.nextResultId,
    };
    fs.writeFileSync(FAKE_DB_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    console.error('[FakeDB] Failed to persist fake-db.json:', err.message);
  }
}
