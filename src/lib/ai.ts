import { GoogleGenAI, Type, Schema } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

export interface ExtractionResult {
  tasks: Array<{
    title: string;
    dueDate: string | null;
    priority: "baixa" | "média" | "alta";
  }>;
  events: Array<{
    title: string;
    date: string;
    time: string | null;
  }>;
  expenses: Array<{
    amount: number;
    description: string;
    category: string;
    date?: string | null;
  }>;
  incomes: Array<{
    amount: number;
    source: string;
    category: string;
    date?: string | null;
  }>;
  deletions?: Array<{
    type: "task" | "event" | "expense" | "income";
    id: number;
    description: string;
  }>;
  edits?: Array<{
    type: "task" | "event" | "expense" | "income";
    id: number;
    description: string;
    changes: {
      title?: string | null;
      dueDate?: string | null;
      date?: string | null;
      time?: string | null;
      amount?: number | null;
      category?: string | null;
      priority?: "baixa" | "média" | "alta" | null;
      status?: "pendente" | "concluída" | null;
    };
  }>;
}

const extractionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    tasks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          dueDate: { type: Type.STRING, nullable: true, description: "YYYY-MM-DD" },
          priority: { type: Type.STRING, enum: ["baixa", "média", "alta"] },
        },
        required: ["title", "priority"],
      },
    },
    events: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          date: { type: Type.STRING, description: "YYYY-MM-DD" },
          time: { type: Type.STRING, nullable: true, description: "HH:mm" },
        },
        required: ["title", "date"],
      },
    },
    expenses: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          amount: { type: Type.NUMBER },
          description: { type: Type.STRING },
          category: { type: Type.STRING },
          date: { type: Type.STRING, nullable: true, description: "YYYY-MM-DD" },
        },
        required: ["amount", "description", "category"],
      },
    },
    incomes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          amount: { type: Type.NUMBER },
          source: { type: Type.STRING },
          category: { type: Type.STRING },
          date: { type: Type.STRING, nullable: true, description: "YYYY-MM-DD" },
        },
        required: ["amount", "source", "category"],
      },
    },
    deletions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, enum: ["task", "event", "expense", "income"] },
          id: { type: Type.INTEGER },
          description: { type: Type.STRING, description: "Descrição legível do item a ser excluído para exibição" },
        },
        required: ["type", "id", "description"],
      },
    },
    edits: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, enum: ["task", "event", "expense", "income"] },
          id: { type: Type.INTEGER },
          description: { type: Type.STRING, description: "Descrição legível do item a ser editado para exibição" },
          changes: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, nullable: true },
              dueDate: { type: Type.STRING, nullable: true },
              date: { type: Type.STRING, nullable: true },
              time: { type: Type.STRING, nullable: true },
              amount: { type: Type.NUMBER, nullable: true },
              category: { type: Type.STRING, nullable: true },
              priority: { type: Type.STRING, nullable: true },
              status: { type: Type.STRING, nullable: true },
            },
          },
        },
        required: ["type", "id", "description", "changes"],
      },
    },
    pixInfo: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        key: { type: Type.STRING, nullable: true, description: "A chave Pix" },
        name: { type: Type.STRING, nullable: true, description: "Nome do titular do Pix" },
        bank: { type: Type.STRING, nullable: true, description: "Banco recebedor" },
        amount: { type: Type.NUMBER, nullable: true, description: "Valor do Pix a ser cobrado" },
      },
    },
  },
  required: ["tasks", "events", "expenses", "incomes"],
};

export async function interpretVoiceCommand(
  transcription: string,
  contextData?: {
    tasks: any[];
    events: any[];
    expenses: any[];
    incomes: any[];
  }
): Promise<ExtractionResult | null> {
  if (!transcription.trim()) return null;

  const today = new Date();
  const dateContext = `Hoje é ${today.toLocaleDateString("pt-BR", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  })} e a hora atual é ${today.toLocaleTimeString("pt-BR", { hour: '2-digit', minute: '2-digit' })}. Data: ${today.toISOString().split("T")[0]}.`;

  const contextStr = contextData 
    ? `\nBase de dados atual do usuário (use para encontrar IDs se o usuário quiser editar/excluir algo):\n${JSON.stringify({
        tasks: contextData.tasks.slice(0, 20),
        events: contextData.events.slice(0, 20),
        expenses: contextData.expenses.slice(0, 20),
        incomes: contextData.incomes.slice(0, 20)
      })}\n`
    : "";

  const prompt = `
Você é a inteligência por trás do Voxa, um assistente pessoal. O usuário acabou de falar o seguinte:
"${transcription}"

${dateContext}${contextStr}

Sua tarefa CRÍTICA é extrair TODAS as intenções da frase e categorizá-las em:
- tasks: criar tarefas a fazer.
- events: criar eventos/reuniões.
- expenses: criar despesas.
- incomes: criar receitas.
- deletions: se o usuário pedir para apagar, cancelar ou excluir algo que já existe na base de dados atual.
- edits: se o usuário pedir para alterar, modificar, concluir ou remarcar algo que já existe na base.
- pixInfo: se o usuário quiser ditar, atualizar, preencher ou configurar os dados do seu PIX (chave, nome, banco, valor) para compartilhamento ou cobrança. Preencha apenas os campos que ele mencionar.

MUITO IMPORTANTE: 
1. O usuário pode pedir para APAGAR ou EDITAR os registros listados na "Base de dados atual do usuário" (passe o 'id' correto).
2. O usuário pode e VAI falar vários comandos ao mesmo tempo (ex: "apaga a reunião com a Ana e atualiza meu pix para banco itaú chave 123").
Você DEVE analisar toda a frase e separar MÚLTIPLAS intenções! Extraia cada ação e adicione no array correspondente ou no objeto pixInfo.

Regras de datas/horas (formato YYYY-MM-DD e HH:mm):
1. Assuma a data de hoje para eventos se não especificado, e para receitas/despesas o padrão também é a data de hoje.
2. Use null para datas/horas totalmente desconhecidas ou não inferíveis.
3. Não ignore nada. Leia o comando inteiro e mapeie tudo o que o usuário quer registrar, alterar ou excluir.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: extractionSchema,
      },
    });

    if (response.text) {
      return JSON.parse(response.text) as ExtractionResult;
    }
    return null;
  } catch (error) {
    console.error("Erro ao interpretar comando de voz:", error);
    throw error;
  }
}

