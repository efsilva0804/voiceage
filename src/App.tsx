import React, { useState } from "react";
import { Mic, Plus, Calendar, CheckSquare, DollarSign, Wallet, Trash2, Square, LayoutDashboard, Edit3, XCircle, Share2, MessageCircle, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useSpeechRecognition } from "./hooks/useSpeechRecognition";
import { interpretVoiceCommand, ExtractionResult } from "./lib/ai";
import { db } from "./lib/db";
import { useLiveQuery } from "dexie-react-hooks";
import { formatCurrency, cn } from "./lib/utils";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

function formatDate(dateStr: string | null) {
  if (!dateStr) return "Sem data";
  try {
    return format(parseISO(dateStr), "dd 'de' MMM", { locale: ptBR });
  } catch {
    return dateStr;
  }
}

type Tab = "home" | "tasks" | "calendar" | "finances";

export default function App() {
  const {
    isListening,
    transcript,
    startListening,
    stopListening,
    isSupported,
  } = useSpeechRecognition();

  const [isProcessing, setIsProcessing] = useState(false);
  const [extractedData, setExtractedData] = useState<ExtractionResult | null>(null);

  // Queries
  const recentTasks = useLiveQuery(() => db.tasks.orderBy("id").reverse().limit(3).toArray());
  const recentEvents = useLiveQuery(() => db.events.orderBy("id").reverse().limit(3).toArray());
  
  const allTasks = useLiveQuery(() => db.tasks.orderBy("id").reverse().toArray());
  const allEvents = useLiveQuery(() => db.events.orderBy("date").toArray());
  const allExpenses = useLiveQuery(() => db.expenses.orderBy("date").reverse().toArray());
  const allIncomes = useLiveQuery(() => db.incomes.orderBy("date").reverse().toArray());

  const todalExpenses = useLiveQuery(async () => {
    const today = new Date().toISOString().split("T")[0];
    const expenses = await db.expenses.where('date').equals(today).toArray();
    return expenses.reduce((acc, curr) => acc + curr.amount, 0);
  });

  const todalIncomes = useLiveQuery(async () => {
    const today = new Date().toISOString().split("T")[0];
    const incomes = await db.incomes.where('date').equals(today).toArray();
    return incomes.reduce((acc, curr) => acc + curr.amount, 0);
  });

  const totalBalance = useLiveQuery(async () => {
    const expenses = await db.expenses.toArray();
    const incomes = await db.incomes.toArray();
    const totalExp = expenses.reduce((acc, curr) => acc + curr.amount, 0);
    const totalInc = incomes.reduce((acc, curr) => acc + curr.amount, 0);
    return totalInc - totalExp;
  });

  const [activeTab, setActiveTab] = useState<Tab>("home");
  const [showReportModal, setShowReportModal] = useState(false);
  const [pixData, setPixData] = useState(() => {
    const saved = localStorage.getItem('voxa_pix_data');
    return saved ? JSON.parse(saved) : { key: 'xxxxxx', name: 'xxxxxxx', bank: 'xxxxx', amount: '' };
  });

  const [showPixModal, setShowPixModal] = useState(false);
  const [editingPixData, setEditingPixData] = useState(pixData);

  const openPixEdit = () => {
    setEditingPixData(pixData);
    setShowPixModal(true);
  };

  const savePixData = () => {
    setPixData(editingPixData);
    localStorage.setItem('voxa_pix_data', JSON.stringify(editingPixData));
    setShowPixModal(false);
  };

  const generateReportText = () => {
    const todayStr = new Date().toISOString().split("T")[0];
    const todayEvents = allEvents?.filter(e => e.date === todayStr) || [];
    const pendingTasks = allTasks?.filter(t => t.status === "pendente") || [];
    
    let text = `📊 *Relatório Diário - Assistente Voxa* 📊\n`;
    text += `📅 *${formatDate(todayStr)}*\n\n`;
    
    text += `*💰 Resumo Financeiro*\n`;
    text += `🟢 Receitas do dia: +${formatCurrency(todalIncomes || 0)}\n`;
    text += `🔴 Despesas do dia: -${formatCurrency(todalExpenses || 0)}\n`;
    text += `🔹 Saldo do dia: ${formatCurrency((todalIncomes || 0) - (todalExpenses || 0))}\n`;
    text += `🔸 Saldo Geral: ${formatCurrency(totalBalance || 0)}\n\n`;

    if (pendingTasks.length > 0) {
      text += `*✅ Tarefas Pendentes (${pendingTasks.length})*\n`;
      pendingTasks.forEach(t => {
        text += `- ${t.title} ${t.dueDate ? `(${formatDate(t.dueDate)})` : ''}\n`;
      });
      text += `\n`;
    }

    if (todayEvents.length > 0) {
      text += `*📅 Agenda de Hoje (${todayEvents.length})*\n`;
      todayEvents.forEach(e => {
        text += `- ${e.time ? `${e.time} - ` : ''}${e.title}\n`;
      });
      text += `\n`;
    }
    
    return text;
  };

  const handleShare = async () => {
    const text = generateReportText();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Relatório Diário Voxa',
          text: text
        });
      } catch (err: any) {
        if (err.name !== 'AbortError' && !err.message.includes('canceled')) {
          console.error('Erro ao compartilhar', err);
        }
      }
    } else {
      // Fallback
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  const handleMicToggle = async () => {
    if (isListening) {
      stopListening();
    } else {
      setExtractedData(null);
      startListening();
    }
  };

  const prevListening = React.useRef(isListening);
  React.useEffect(() => {
    if (prevListening.current && !isListening) {
      // Quando parar de ouvir (seja pelo botão ou automaticamente pelo navegador), processamos o texto:
      if (transcript.trim().length > 0 && !extractedData && !isProcessing) {
        processTranscript(transcript);
      }
    }
    prevListening.current = isListening;
  }, [isListening, transcript, extractedData, isProcessing]);

  const processTranscript = async (text: string) => {
    setIsProcessing(true);
    try {
      const result = await interpretVoiceCommand(text, {
        tasks: allTasks || [],
        events: allEvents || [],
        expenses: allExpenses || [],
        incomes: allIncomes || []
      });
      if (result) {
        setExtractedData({
          tasks: result.tasks || [],
          events: result.events || [],
          expenses: result.expenses || [],
          incomes: result.incomes || [],
          edits: result.edits || [],
          deletions: result.deletions || [],
          pixInfo: result.pixInfo || null
        });
      } else {
        setExtractedData({ tasks: [], events: [], expenses: [], incomes: [], edits: [], deletions: [] });
      }
    } catch (err) {
      console.error(err);
      // Evita usar alert() que pode quebrar o iFrame e cria uma resposta vazia para o modal não travar
      setExtractedData({ tasks: [], events: [], expenses: [], incomes: [], edits: [], deletions: [] });
    } finally {
      setIsProcessing(false);
    }
  };

  const saveExtractedData = async () => {
    if (!extractedData) return;
    const now = new Date().toISOString();
    
    if (extractedData.tasks && extractedData.tasks.length > 0) {
      await db.tasks.bulkAdd(extractedData.tasks.map(t => ({ ...t, status: "pendente", createdAt: now })));
    }
    if (extractedData.events && extractedData.events.length > 0) {
      await db.events.bulkAdd(extractedData.events.map(e => ({ ...e, createdAt: now })));
    }
    if (extractedData.expenses && extractedData.expenses.length > 0) {
      await db.expenses.bulkAdd(extractedData.expenses.map(e => ({ ...e, date: e.date || now.split("T")[0], createdAt: now })));
    }
    if (extractedData.incomes && extractedData.incomes.length > 0) {
      await db.incomes.bulkAdd(extractedData.incomes.map(i => ({ ...i, date: i.date || now.split("T")[0], createdAt: now })));
    }

    if (extractedData.deletions && extractedData.deletions.length > 0) {
      for (const del of extractedData.deletions) {
         if (del.type === 'task') await db.tasks.delete(del.id);
         if (del.type === 'event') await db.events.delete(del.id);
         if (del.type === 'expense') await db.expenses.delete(del.id);
         if (del.type === 'income') await db.incomes.delete(del.id);
      }
    }

    if (extractedData.edits && extractedData.edits.length > 0) {
      for (const edit of extractedData.edits) {
          const table = edit.type === 'task' ? db.tasks : 
                        edit.type === 'event' ? db.events : 
                        edit.type === 'expense' ? db.expenses : db.incomes;
          
          const safeChanges: any = {};
          for (const key of Object.keys(edit.changes)) {
             const val = (edit.changes as any)[key];
             if (val !== undefined && val !== null) {
                safeChanges[key] = val;
             }
          }
          if (Object.keys(safeChanges).length > 0) {
             await table.update(edit.id, safeChanges);
          }
      }
    }

    if (extractedData.pixInfo) {
      const prev = { ...pixData };
      const merged = { ...prev };
      if (extractedData.pixInfo.key) merged.key = extractedData.pixInfo.key;
      if (extractedData.pixInfo.name) merged.name = extractedData.pixInfo.name;
      if (extractedData.pixInfo.bank) merged.bank = extractedData.pixInfo.bank;
      if (extractedData.pixInfo.amount) merged.amount = String(extractedData.pixInfo.amount);
      
      localStorage.setItem('voxa_pix_data', JSON.stringify(merged));
      setPixData(merged);
    }

    setExtractedData(null);
  };

  const removeExtractedItem = (type: keyof ExtractionResult, index: number) => {
    setExtractedData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        [type]: prev[type] ? (prev[type] as any[]).filter((_, i) => i !== index) : []
      };
    });
  };

  const hasExtractedItems = extractedData && (
    (extractedData.tasks && extractedData.tasks.length > 0) ||
    (extractedData.events && extractedData.events.length > 0) ||
    (extractedData.expenses && extractedData.expenses.length > 0) ||
    (extractedData.incomes && extractedData.incomes.length > 0) ||
    (extractedData.deletions && extractedData.deletions.length > 0) ||
    (extractedData.edits && extractedData.edits.length > 0) ||
    (extractedData.pixInfo != null)
  );

  const toggleTaskStatus = async (id: number, currentStatus: "pendente" | "concluída") => {
    await db.tasks.update(id, { status: currentStatus === "pendente" ? "concluída" : "pendente" });
  };

  const deleteTask = async (id: number) => await db.tasks.delete(id);
  const deleteEvent = async (id: number) => await db.events.delete(id);
  const deleteExpense = async (id: number) => await db.expenses.delete(id);
  const deleteIncome = async (id: number) => await db.incomes.delete(id);

  return (
    <div className="min-h-screen bg-[#0A0B10] text-[#E0E2EE] font-sans pb-32 overflow-hidden flex flex-col pt-6">
      {/* Header */}
      <header className="px-6 flex justify-between items-center mb-6">
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-widest text-[#7D81AD] font-bold mb-1">Assistente Pessoal</span>
          <h1 className="text-2xl font-medium tracking-tight">
            {activeTab === "home" && <span>Olá. <span className="text-[#7D81AD] font-normal">Como posso ajudar?</span></span>}
            {activeTab === "tasks" && <span>Suas Tarefas</span>}
            {activeTab === "calendar" && <span>Sua Agenda</span>}
            {activeTab === "finances" && <span>Suas Finanças</span>}
          </h1>
        </div>
        {activeTab === "home" && (
           <button onClick={() => setShowReportModal(true)} className="w-10 h-10 rounded-full bg-[#1C1F32] flex items-center justify-center text-[#A5A6F6] hover:bg-[#24273E] transition-colors border border-[#24273E]">
             <Share2 className="w-5 h-5" />
           </button>
        )}
      </header>

      {/* Main Content */}
      <main className="px-6 max-w-md mx-auto w-full relative flex-1 flex flex-col gap-6 overflow-y-auto">
        {activeTab === "home" && (
          <motion.div initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}} className="space-y-6 flex-1">
            {/* Quick Summary */}
            <div className="bg-gradient-to-br from-[#161825] to-[#11121C] border border-[#24273E] rounded-[2rem] p-6 flex flex-col gap-6 shadow-2xl relative overflow-hidden">
              {/* Subtle background glow */}
              <div className="absolute -top-10 -right-10 w-40 h-40 bg-[#A5A6F6] blur-[100px] opacity-10 rounded-full pointer-events-none"></div>
              
              <div className="flex justify-between items-center relative z-10">
                <h2 className="text-xs font-bold text-[#A5A6F6] uppercase tracking-widest flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#A5A6F6] animate-pulse"></span>
                  Hoje
                </h2>
                <div className="flex gap-5">
                  <div className="text-center">
                    <p className="text-xl font-medium text-white">{recentTasks?.filter(t => t.status === "pendente").length || 0}</p>
                    <p className="text-[9px] text-[#7D81AD] uppercase tracking-widest font-bold">Tarefas</p>
                  </div>
                  <div className="w-[1px] h-8 bg-[#24273E] self-center"></div>
                  <div className="text-center">
                    <p className="text-xl font-medium text-white">{recentEvents?.length || 0}</p>
                    <p className="text-[9px] text-[#7D81AD] uppercase tracking-widest font-bold">Eventos</p>
                  </div>
                </div>
              </div>

              <div className="pt-2 relative z-10">
                <p className="text-[10px] text-[#7D81AD] font-medium mb-1 uppercase tracking-widest">Saldo do Dia</p>
                <div className="flex items-baseline gap-2">
                  <p className={cn("text-3xl font-light tracking-tight", (todalIncomes || 0) - (todalExpenses || 0) >= 0 ? "text-white" : "text-rose-400")}>
                    {formatCurrency((todalIncomes || 0) - (todalExpenses || 0))}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 relative z-10">
                <div className="bg-[#1C1F32]/50 border border-[#24273E]/50 p-4 rounded-2xl flex flex-col justify-center">
                  <p className="text-[9px] uppercase tracking-widest font-bold text-emerald-400 mb-1">Receitas</p>
                  <p className="text-sm font-medium text-white">+{formatCurrency(todalIncomes || 0)}</p>
                </div>
                <div className="bg-[#1C1F32]/50 border border-[#24273E]/50 p-4 rounded-2xl flex flex-col justify-center">
                  <p className="text-[9px] uppercase tracking-widest font-bold text-rose-400 mb-1">Despesas</p>
                  <p className="text-sm font-medium text-white">-{formatCurrency(todalExpenses || 0)}</p>
                </div>
              </div>
            </div>

            {/* Recents area */}
            <div className="bg-[#161825]/50 border border-[#24273E] rounded-3xl p-5 flex flex-col overflow-hidden">
              <h2 className="text-[11px] font-bold text-[#7D81AD] uppercase tracking-widest mb-4">Atividades Recentes</h2>
              
              <div className="space-y-4 overflow-hidden">
                {recentTasks?.map((task) => (
                  <div key={task.id} className="flex items-start gap-3 border-l-2 border-[#A5A6F6] pl-3 py-1">
                    <div className="flex-1">
                      <p className="text-xs font-semibold">{task.title}</p>
                      <p className="text-[10px] text-[#7D81AD]">{formatDate(task.dueDate)}</p>
                    </div>
                  </div>
                ))}

                {recentEvents?.map((ev) => (
                  <div key={ev.id} className="flex items-start gap-3 border-l-2 border-[#333754] pl-3 py-1">
                    <div className="flex-1">
                      <p className="text-xs font-semibold">{ev.title}</p>
                      <p className="text-[10px] text-[#7D81AD]">{formatDate(ev.date)} {ev.time ? `às ${ev.time}` : ""}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {activeTab === "tasks" && (
          <motion.div initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}} className="space-y-4 flex-1">
             {allTasks?.length === 0 && <p className="text-[#7D81AD] text-sm text-center py-10">Nenhuma tarefa encontrada.</p>}
             {allTasks?.map((task) => (
                <div key={task.id} className={cn("bg-[#161825] border border-[#24273E] rounded-2xl p-4 flex items-center justify-between shadow-lg transition-all", task.status === 'concluída' && "opacity-50")}>
                  <div className="flex items-center gap-3 flex-1 overflow-hidden">
                    <button onClick={() => task.id && toggleTaskStatus(task.id, task.status)} className="text-[#A5A6F6] focus:outline-none">
                      {task.status === "concluída" ? <CheckSquare className="w-6 h-6" /> : <Square className="w-6 h-6" />}
                    </button>
                    <div className="flex-1">
                      <p className={cn("text-sm font-semibold", task.status === 'concluída' && "line-through text-[#7D81AD]")}>{task.title}</p>
                      <p className="text-[10px] text-[#7D81AD]">Prazo: {formatDate(task.dueDate)} • {task.priority}</p>
                    </div>
                  </div>
                  <button onClick={() => task.id && deleteTask(task.id)} className="text-rose-400 p-2 opacity-50 hover:opacity-100">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
             ))}
          </motion.div>
        )}

        {activeTab === "calendar" && (
          <motion.div initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}} className="space-y-4 flex-1">
             {allEvents?.length === 0 && <p className="text-[#7D81AD] text-sm text-center py-10">Nenhum evento na agenda.</p>}
             {allEvents?.map((ev) => (
                <div key={ev.id} className="bg-[#161825] border border-[#24273E] rounded-2xl p-4 flex items-center justify-between shadow-lg">
                  <div className="flex items-start gap-4 flex-1 overflow-hidden">
                    <div className="bg-[#24273E] px-3 py-2 rounded-xl text-center min-w-[3.5rem]">
                       <p className="text-[10px] text-[#A5A6F6] font-bold uppercase">{format(parseISO(ev.date), "MMM", {locale: ptBR})}</p>
                       <p className="text-lg font-bold">{format(parseISO(ev.date), "dd")}</p>
                    </div>
                    <div className="flex-1 pt-1">
                      <p className="text-sm font-semibold">{ev.title}</p>
                      {ev.time && <p className="text-[10px] text-[#7D81AD] mt-1">{ev.time}</p>}
                    </div>
                  </div>
                  <button onClick={() => ev.id && deleteEvent(ev.id)} className="text-rose-400 p-2 opacity-50 hover:opacity-100">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
             ))}
          </motion.div>
        )}

        {activeTab === "finances" && (
          <motion.div initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}} className="space-y-6 flex-1">
            <div className="bg-gradient-to-br from-[#161825] to-[#0A0B10] border border-[#24273E] rounded-3xl p-6 shadow-xl text-center">
              <p className="text-[10px] font-bold text-[#7D81AD] uppercase tracking-widest mb-2">Saldo Atual</p>
              <p className={cn("text-3xl font-mono", (totalBalance || 0) >= 0 ? "text-emerald-400" : "text-rose-400")}>
                {formatCurrency(totalBalance || 0)}
              </p>
            </div>

            <div className="bg-[#1C1F32] border border-[#24273E] rounded-3xl p-5 shadow-lg relative overflow-hidden">
               <div className="absolute -top-10 -left-10 w-32 h-32 bg-emerald-400 blur-[80px] opacity-10 rounded-full pointer-events-none"></div>
               <div className="flex items-center justify-between mb-4 relative z-10">
                 <h3 className="text-[11px] font-bold text-[#A5A6F6] uppercase tracking-widest flex items-center gap-2">
                   <Wallet className="w-4 h-4" />
                   Minha Chave Pix
                 </h3>
                 <div className="flex gap-2">
                   <button 
                     onClick={openPixEdit}
                     className="w-8 h-8 rounded-full bg-[#24273E] flex items-center justify-center text-[#A5A6F6] hover:bg-[#333754] transition-colors"
                   >
                     <Edit3 className="w-3.5 h-3.5" />
                   </button>
                   <button 
                     onClick={() => {
                       const pixText = `*Meus Dados Pix*\n🔑 Chave: ${pixData.key}\n👤 Nome: ${pixData.name}\n🏦 Banco: ${pixData.bank}\n💰 Valor: ${pixData.amount ? formatCurrency(Number(pixData.amount)) : '-'}`;
                       if (navigator.share) {
                         navigator.share({ title: 'Minha Chave Pix', text: pixText }).catch((err) => {
                           if (err.name !== 'AbortError' && !err.message.includes('canceled')) {
                             console.error(err);
                           }
                         });
                       } else {
                         window.open(`https://wa.me/?text=${encodeURIComponent(pixText)}`, '_blank');
                       }
                     }}
                     className="w-8 h-8 rounded-full bg-[#24273E] flex items-center justify-center text-[#A5A6F6] hover:bg-[#333754] transition-colors"
                   >
                     <Share2 className="w-3.5 h-3.5" />
                   </button>
                 </div>
               </div>
               
               <div className="space-y-3 relative z-10">
                 <div className="flex justify-between items-center border-b border-[#24273E] pb-2">
                   <p className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold">🔑 Chave</p>
                   <p className="text-sm font-mono text-white">{pixData.key}</p>
                 </div>
                 <div className="flex justify-between items-center border-b border-[#24273E] pb-2">
                   <p className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold">👤 Nome</p>
                   <p className="text-sm font-medium text-white">{pixData.name}</p>
                 </div>
                 <div className="flex justify-between items-center border-b border-[#24273E] pb-2">
                   <p className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold">🏦 Banco</p>
                   <p className="text-sm font-medium text-white">{pixData.bank}</p>
                 </div>
                 <div className="flex justify-between items-center">
                   <p className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold">💰 Valor</p>
                   <p className="text-sm font-medium text-emerald-400 font-mono">{pixData.amount ? formatCurrency(Number(pixData.amount)) : '-'}</p>
                 </div>
               </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-[11px] font-bold text-[#7D81AD] uppercase tracking-widest mb-2">Histórico de Transações</h3>
              {(!allExpenses?.length && !allIncomes?.length) && <p className="text-[#7D81AD] text-sm text-center py-6">Nenhuma transação.</p>}
              
              {/* Combine and sort for MVP timeline */}
              {[...(allExpenses || []).map(e => ({...e, type: 'desc'}), ), ...(allIncomes || []).map(i => ({...i, type: 'inc'}))]
                .sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                .map((t, idx) => (
                  <div key={`${t.type}-${idx}`} className="bg-[#1C1F32] border border-[#24273E] rounded-2xl p-4 flex items-center justify-between">
                    <div className="flex-1">
                       <p className="text-sm font-semibold">{t.type === 'desc' ? (t as any).description : (t as any).source}</p>
                       <p className="text-[10px] text-[#7D81AD] mt-1">{formatDate(t.date)} • {t.category}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className={cn("text-sm font-mono font-bold", t.type === 'inc' ? "text-emerald-400" : "text-rose-400")}>
                        {t.type === 'inc' ? '+' : '-'}{formatCurrency(t.amount)}
                      </p>
                      <button onClick={() => t.id && (t.type === 'desc' ? deleteExpense(t.id) : deleteIncome(t.id))} className="text-rose-400 opacity-50 hover:opacity-100">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
              ))}
            </div>
          </motion.div>
        )}
      </main>

      {/* Report Modal */}
      <AnimatePresence>
        {showReportModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#0A0B10]/90 backdrop-blur-md z-50 flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-gradient-to-b from-[#161825] to-[#0A0B10] border border-[#24273E] rounded-[40px] w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[85vh] relative"
            >
              <div className="p-6 flex justify-between items-center border-b border-[#24273E] relative z-10 bg-[#161825]">
                <h2 className="text-sm font-bold text-[#A5A6F6] uppercase tracking-widest flex items-center gap-2">
                  <MessageCircle className="w-5 h-5" />
                  Relatório Diário
                </h2>
                <button onClick={() => setShowReportModal(false)} className="text-[#7D81AD] hover:text-white transition-colors">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <div className="p-6 overflow-y-auto flex-1 relative z-10 text-[13px] whitespace-pre-wrap bg-[#0A0B10]/50 font-mono text-[#E0E2EE] leading-relaxed">
                {generateReportText()}
              </div>
              
              <div className="p-5 bg-[#0A0B10] border-t border-[#24273E] flex gap-3 relative z-10 pb-8">
                <button 
                  onClick={() => setShowReportModal(false)}
                  className="flex-[0.5] py-3 px-4 rounded-xl font-bold text-xs bg-[#1C1F32] text-[#7D81AD] hover:text-white transition-colors"
                >
                  FECHAR
                </button>
                <button 
                  onClick={handleShare}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-[#A5A6F6] text-[#0A0B10] shadow-lg hover:bg-[#8183F4] transition-all flex items-center justify-center gap-2"
                >
                  <Share2 className="w-4 h-4" />
                  COMPARTILHAR
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pix Edit Modal */}
      <AnimatePresence>
        {showPixModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#0A0B10]/90 backdrop-blur-md z-50 flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-gradient-to-b from-[#161825] to-[#0A0B10] border border-[#24273E] rounded-[40px] w-full max-w-sm overflow-hidden shadow-2xl flex flex-col relative"
            >
              <div className="p-6 flex justify-between items-center border-b border-[#24273E] relative z-10 bg-[#161825]">
                <h2 className="text-sm font-bold text-[#A5A6F6] uppercase tracking-widest flex items-center gap-2">
                  <Wallet className="w-5 h-5" />
                  Editar Dados Pix
                </h2>
                <button onClick={() => setShowPixModal(false)} className="text-[#7D81AD] hover:text-white transition-colors">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <div className="p-6 overflow-y-auto flex-1 relative z-10 space-y-4">
                <div>
                  <label className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold mb-1 block">Chave Pix</label>
                  <input 
                    type="text" 
                    value={editingPixData.key} 
                    onChange={e => setEditingPixData({...editingPixData, key: e.target.value})}
                    className="w-full bg-[#1C1F32] border border-[#24273E] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#A5A6F6] transition-colors"
                    placeholder="Sua chave Pix"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold mb-1 block">Nome do Titular</label>
                  <input 
                    type="text" 
                    value={editingPixData.name} 
                    onChange={e => setEditingPixData({...editingPixData, name: e.target.value})}
                    className="w-full bg-[#1C1F32] border border-[#24273E] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#A5A6F6] transition-colors"
                    placeholder="Seu nome"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold mb-1 block">Instituição (Banco)</label>
                  <input 
                    type="text" 
                    value={editingPixData.bank} 
                    onChange={e => setEditingPixData({...editingPixData, bank: e.target.value})}
                    className="w-full bg-[#1C1F32] border border-[#24273E] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#A5A6F6] transition-colors"
                    placeholder="Nome do banco"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#7D81AD] uppercase tracking-wider font-bold mb-1 block">Valor (R$)</label>
                  <input 
                    type="number" 
                    value={editingPixData.amount} 
                    onChange={e => setEditingPixData({...editingPixData, amount: e.target.value})}
                    className="w-full bg-[#1C1F32] border border-[#24273E] rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#A5A6F6] transition-colors"
                    placeholder="0.00"
                  />
                </div>
              </div>
              
              <div className="p-5 bg-[#0A0B10] border-t border-[#24273E] flex gap-3 relative z-10">
                <button 
                  onClick={() => setShowPixModal(false)}
                  className="flex-[0.5] py-3 px-4 rounded-xl font-bold text-xs bg-[#1C1F32] text-[#7D81AD] hover:text-white transition-colors"
                >
                  CANCELAR
                </button>
                <button 
                  onClick={savePixData}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-emerald-400 text-[#0A0B10] shadow-lg hover:bg-emerald-300 transition-all flex items-center justify-center gap-2"
                >
                  <CheckSquare className="w-4 h-4" />
                  SALVAR
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Voice Overlay & Processing UI */}
      <AnimatePresence>
        {(isListening || isProcessing || extractedData) && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#0A0B10]/90 backdrop-blur-md z-40 flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-gradient-to-b from-[#161825] to-[#0A0B10] border border-[#24273E] rounded-[40px] w-full max-w-sm overflow-hidden shadow-2xl flex flex-col max-h-[80vh] relative"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(165,166,246,0.1)_0%,transparent_70%)] pointer-events-none"></div>
              
              <div className="p-6 overflow-y-auto flex-1 relative z-10">
                {isListening && (
                  <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
                    <div className="relative mb-8">
                      <motion.div 
                        animate={{ scale: [1, 1.5, 1], opacity: [0.5, 0, 0.5] }} 
                        transition={{ repeat: Infinity, duration: 1.5 }}
                        className="absolute inset-0 rounded-full shadow-[0_0_60px_rgba(165,166,246,0.2)]"
                      />
                      <div className="relative w-32 h-32 rounded-full bg-gradient-to-br from-[#A5A6F6] to-[#6366F1] flex items-center justify-center shadow-[0_0_60px_rgba(99,102,241,0.4)]">
                        <Mic className="w-12 h-12 text-white" />
                      </div>
                    </div>
                    <div className="flex gap-1 h-6 items-end mb-4">
                      {/* Fake equalizer */}
                      {[2, 5, 3, 6, 4, 2].map((h, i) => (
                        <motion.div 
                           key={i}
                           animate={{ height: isListening ? `${h * 4}px` : "4px" }}
                           transition={{ repeat: Infinity, duration: 0.5, ease: "easeInOut", repeatType: "mirror", delay: i * 0.1 }}
                           className="w-1 bg-[#A5A6F6] rounded-full" 
                        />
                      ))}
                    </div>
                    <h3 className="text-[11px] font-bold text-[#7D81AD] uppercase tracking-widest mt-4">Estou ouvindo...</h3>
                    <p className="mt-4 text-xl font-light text-white italic">"{transcript}"</p>
                  </div>
                )}
                
                {isProcessing && !isListening && (
                  <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
                    <div className="w-16 h-16 border-4 border-[#24273E] border-t-[#A5A6F6] rounded-full animate-spin shadow-[0_0_40px_rgba(165,166,246,0.2)]"></div>
                    <p className="mt-8 text-[11px] font-bold text-[#7D81AD] uppercase tracking-widest">Interpretando a sua fala...</p>
                  </div>
                )}

                {extractedData && !isListening && !isProcessing && (
                  <div className="space-y-4 pb-4">
                    <h3 className="text-[11px] font-bold text-[#A5A6F6] uppercase tracking-widest mb-4 text-center">Ações Detectadas</h3>
                    
                    {extractedData.tasks && extractedData.tasks.map((t, i) => (
                      <div key={`task-${i}`} className="bg-[#1C1F32] border border-[#24273E] rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-[#A5A6F6] text-[9px] font-bold uppercase">
                            <CheckSquare className="w-4 h-4"/> Nova Tarefa
                          </div>
                          <button onClick={() => removeExtractedItem("tasks", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold">{t.title}</p>
                        <p className="text-[10px] text-[#7D81AD] mt-1">Prazo: {formatDate(t.dueDate)} • Prioridade: {t.priority}</p>
                      </div>
                    ))}

                    {extractedData.events && extractedData.events.map((e, i) => (
                      <div key={`event-${i}`} className="bg-[#1C1F32] border border-[#24273E] rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-[#6366F1] text-[9px] font-bold uppercase">
                            <Calendar className="w-4 h-4"/> Novo Evento
                          </div>
                          <button onClick={() => removeExtractedItem("events", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold">{e.title}</p>
                        <p className="text-[10px] text-[#7D81AD] mt-1">{formatDate(e.date)} {e.time ? `• ${e.time}` : ""}</p>
                      </div>
                    ))}

                    {extractedData.expenses && extractedData.expenses.map((ex, i) => (
                      <div key={`exp-${i}`} className="bg-[#1C1F32] border border-[#24273E] rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-rose-400 text-[9px] font-bold uppercase">
                            <DollarSign className="w-4 h-4"/> Nova Despesa
                          </div>
                          <button onClick={() => removeExtractedItem("expenses", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold">{ex.description}</p>
                        <p className="text-[10px] text-[#7D81AD] mt-1">{formatCurrency(ex.amount)} • {ex.category}</p>
                      </div>
                    ))}

                    {extractedData.incomes && extractedData.incomes.map((inc, i) => (
                      <div key={`inc-${i}`} className="bg-[#1C1F32] border border-[#24273E] rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-emerald-400 text-[9px] font-bold uppercase">
                            <Plus className="w-4 h-4"/> Novo Recebimento
                          </div>
                          <button onClick={() => removeExtractedItem("incomes", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold">{inc.source}</p>
                        <p className="text-[10px] text-[#7D81AD] mt-1">{formatCurrency(inc.amount)} • {inc.category}</p>
                      </div>
                    ))}

                    {extractedData.deletions && extractedData.deletions.map((del, i) => (
                      <div key={`del-${i}`} className="bg-[#1C1F32] border border-rose-500/50 rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-rose-400 text-[9px] font-bold uppercase">
                            <XCircle className="w-4 h-4"/> Excluir
                          </div>
                          <button onClick={() => removeExtractedItem("deletions", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold line-through text-[#7D81AD]">{del.description}</p>
                      </div>
                    ))}

                    {extractedData.edits && extractedData.edits.map((edit, i) => (
                      <div key={`edit-${i}`} className="bg-[#1C1F32] border border-amber-500/50 rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-amber-400 text-[9px] font-bold uppercase">
                            <Edit3 className="w-4 h-4"/> Editar
                          </div>
                          <button onClick={() => removeExtractedItem("edits", i)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold text-[#E0E2EE] mb-1">{edit.description}</p>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {Object.entries(edit.changes).map(([k, v]) => {
                             if (v === null || v === undefined) return null;
                             return (
                               <span key={k} className="bg-[#24273E] text-[#A5A6F6] text-[9px] uppercase tracking-widest px-2 py-1 rounded-md">
                                 {k}: {String(v)}
                               </span>
                             )
                          })}
                        </div>
                      </div>
                    ))}

                    {extractedData.pixInfo && (
                      <div className="bg-[#1C1F32] border border-cyan-500/50 rounded-2xl p-4 shadow-lg text-left relative group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2 text-cyan-400 text-[9px] font-bold uppercase">
                            <Wallet className="w-4 h-4"/> Atualizar Chave Pix
                          </div>
                          <button onClick={() => setExtractedData(prev => prev ? {...prev, pixInfo: null} : null)} className="text-[#7D81AD] hover:text-rose-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold text-[#E0E2EE] mb-2">Dados percebidos:</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {extractedData.pixInfo.key && <span className="bg-[#24273E] text-cyan-400 text-[10px] px-2 py-1 rounded-md">🔑 {extractedData.pixInfo.key}</span>}
                          {extractedData.pixInfo.name && <span className="bg-[#24273E] text-cyan-400 text-[10px] px-2 py-1 rounded-md">👤 {extractedData.pixInfo.name}</span>}
                          {extractedData.pixInfo.bank && <span className="bg-[#24273E] text-cyan-400 text-[10px] px-2 py-1 rounded-md">🏦 {extractedData.pixInfo.bank}</span>}
                          {extractedData.pixInfo.amount && <span className="bg-[#24273E] text-cyan-400 text-[10px] px-2 py-1 rounded-md">💰 {formatCurrency(Number(extractedData.pixInfo.amount))}</span>}
                        </div>
                      </div>
                    )}

                    {!hasExtractedItems && (
                      <p className="text-center text-[#7D81AD] py-8">Nenhuma ação identificada ou todas foram removidas.</p>
                    )}
                  </div>
                )}
              </div>
              
              {/* Bottom Actions for Modal */}
              <div className="p-5 bg-[#0A0B10] border-t border-[#24273E] flex gap-3 relative z-10 pb-8">
                {extractedData ? (
                  <>
                    <button 
                      onClick={() => setExtractedData(null)}
                      className="flex-[0.5] py-3 px-4 rounded-xl font-bold text-xs bg-[#1C1F32] text-[#7D81AD] hover:text-white transition-colors"
                    >
                      CANCELAR
                    </button>
                    {hasExtractedItems && (
                      <button 
                        onClick={saveExtractedData}
                        className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-[#A5A6F6] text-[#0A0B10] shadow-lg hover:bg-[#8183F4] transition-all"
                      >
                        CONFIRMAR TUDO
                      </button>
                    )}
                  </>
                ) : (
                  <button 
                    onClick={() => {stopListening(); setExtractedData(null); setIsProcessing(false);}}
                    className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-[#1C1F32] text-[#7D81AD] hover:text-white transition-colors"
                  >
                    FECHAR
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Navigation & Interstitial FAB */}
      <div className="fixed bottom-0 left-0 right-0 z-30">
        <div className="max-w-md mx-auto w-full relative">
          
          {/* FAB - Overlapping Navigation */}
          <div className="absolute left-1/2 -top-6 -translate-x-1/2 z-40">
            <button
              onClick={handleMicToggle}
              className={cn(
                "rounded-full w-16 h-16 flex items-center justify-center shadow-2xl text-white transition-all transform hover:scale-105 active:scale-95",
                isListening ? "bg-rose-500 shadow-[0_0_40px_rgba(244,63,94,0.4)]" : "bg-gradient-to-br from-[#A5A6F6] to-[#6366F1] shadow-[0_0_40px_rgba(99,102,241,0.5)] border-[4px] border-[#0A0B10]"
              )}
            >
              {isListening ? <Mic className="w-8 h-8 animate-pulse text-white" /> : <Mic className="w-8 h-8" />}
            </button>
          </div>

          <nav className="bg-[#161825] border-t border-[#24273E] px-6 h-20 flex justify-between items-center pb-safe text-[#7D81AD]">
            <button onClick={() => setActiveTab("home")} className={cn("p-2 transition-all flex flex-col items-center gap-1", activeTab === "home" && "text-[#A5A6F6]")}>
              <LayoutDashboard className="w-6 h-6" />
              <span className="text-[9px] uppercase tracking-widest font-bold">Home</span>
            </button>
            <button onClick={() => setActiveTab("tasks")} className={cn("p-2 transition-all pr-8 flex flex-col items-center gap-1", activeTab === "tasks" && "text-[#A5A6F6]")}>
              <CheckSquare className="w-6 h-6" />
              <span className="text-[9px] uppercase tracking-widest font-bold">Tarefas</span>
            </button>
            <button onClick={() => setActiveTab("calendar")} className={cn("p-2 transition-all pl-8 flex flex-col items-center gap-1", activeTab === "calendar" && "text-[#A5A6F6]")}>
              <Calendar className="w-6 h-6" />
              <span className="text-[9px] uppercase tracking-widest font-bold">Agenda</span>
            </button>
            <button onClick={() => setActiveTab("finances")} className={cn("p-2 transition-all flex flex-col items-center gap-1", activeTab === "finances" && "text-[#A5A6F6]")}>
              <Wallet className="w-6 h-6" />
              <span className="text-[9px] uppercase tracking-widest font-bold">Finanças</span>
            </button>
          </nav>
        </div>
      </div>
      
    </div>
  );
}

