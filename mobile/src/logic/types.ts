export type ReceiptStatus = 'pending' | 'analyzing' | 'waiting_rate' | 'done' | 'error';

export const CATEGORIES = ['Cibo e Ristorazione', 'Trasporti', 'Shopping', 'Servizi', 'Altro'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface Receipt {
  id: string;
  projectId: string;
  date: string | null;
  amount: number | null;
  currency: string | null;
  amountEur: number | null;
  rate: number | null;
  rateDate: string | null;
  rateSource: string | null;
  merchant: string;
  place: string;
  category: Category;
  subcategory: string;
  file: string;
  hash: string;
  status: ReceiptStatus;
  error: string | null;
  attempts: number;
  author: string;
  possibleDuplicateOf: string | null;
  /** Tag per raggruppare gli scontrini nel progetto. */
  tags: string[];
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}
