import Dexie, { type Table } from "dexie";

export interface Task {
  id?: number;
  title: string;
  dueDate: string | null; // ISO Date String or null
  priority: "baixa" | "média" | "alta";
  status: "pendente" | "concluída";
  createdAt: string;
}

export interface Event {
  id?: number;
  title: string;
  date: string; // ISO Date String YYYY-MM-DD
  time: string | null; // HH:mm or null
  createdAt: string;
}

export interface Expense {
  id?: number;
  amount: number;
  description: string;
  category: string;
  date: string; // ISO Date String
  createdAt: string;
}

export interface Income {
  id?: number;
  amount: number;
  source: string;
  category: string;
  date: string; // ISO Date String
  createdAt: string;
}

export class VoxaDB extends Dexie {
  tasks!: Table<Task, number>;
  events!: Table<Event, number>;
  expenses!: Table<Expense, number>;
  incomes!: Table<Income, number>;

  constructor() {
    super("VoxaDB");
    this.version(1).stores({
      tasks: "++id, dueDate, status",
      events: "++id, date",
      expenses: "++id, date, category",
      incomes: "++id, date",
    });
  }
}

export const db = new VoxaDB();
