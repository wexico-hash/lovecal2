
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  format, 
  addMonths, 
  endOfMonth, 
  eachDayOfInterval, 
  isSameDay, 
  endOfWeek
} from 'date-fns';
import { 
  ChevronLeft, 
  ChevronRight, 
  Upload, 
  BrainCircuit, 
  Heart, 
  Calendar as CalendarIcon,
  MessageSquare,
  Image as ImageIcon,
  AlertCircle,
  Loader2,
  Droplet,
  Check,
  Plus,
  X,
  Download,
  HelpCircle,
  Share
} from 'lucide-react';
import { DayData, MoodType, CorrelationAnalysis } from './types';
import { analyzeChatMood, correlateCycleAndMood, analyzeBatchChatMood } from './services/geminiService';
import { MoodIcon } from './components/MoodIcon';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

// Helper functions to replace missing date-fns imports
const parseDate = (dateStr: string) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const getStartOfWeek = (date: Date) => {
  const d = new Date(date);
  const day = d.getDay(); // 0 is Sunday
  const diff = d.getDate() - day;
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
};

const getStartOfMonth = (date: Date) => {
  return new Date(date.getFullYear(), date.getMonth(), 1);
};

const App: React.FC = () => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [daysData, setDaysData] = useState<Record<string, DayData>>({});
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<CorrelationAnalysis | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string>("");
  const [isQuickLogMode, setIsQuickLogMode] = useState(false);
  
  // Install Prompt State
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showHelp, setShowHelp] = useState(false);

  // Keep a ref to daysData for accessing the latest state inside async loops without closure staleness issues
  const daysDataRef = useRef(daysData);
  useEffect(() => {
    daysDataRef.current = daysData;
  }, [daysData]);

  // Load from local storage
  useEffect(() => {
    const saved = localStorage.getItem('harmony_data');
    if (saved) {
      setDaysData(JSON.parse(saved));
    }
  }, []);

  // Save to local storage
  useEffect(() => {
    if (Object.keys(daysData).length > 0) {
      localStorage.setItem('harmony_data', JSON.stringify(daysData));
    }
  }, [daysData]);

  // Handle PWA Install Prompt
  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) {
      setShowHelp(true); // Fallback to help if prompt not available (e.g. iOS or already installed)
      return;
    }
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const monthStart = getStartOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const calendarStart = getStartOfWeek(monthStart);
  const calendarEnd = endOfWeek(monthEnd);
  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  const togglePeriod = (dateStr: string) => {
    setDaysData(prev => ({
      ...prev,
      [dateStr]: {
        ...prev[dateStr],
        date: dateStr,
        isPeriod: !prev[dateStr]?.isPeriod
      }
    }));
  };

  const handleDayClick = (day: Date) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    if (isQuickLogMode) {
      togglePeriod(dateStr);
    } else {
      setSelectedDay(dateStr);
    }
  };

  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !selectedDay) return;

    // Basic size check (limit to ~1MB to save localStorage space)
    if (file.size > 1024 * 1024) {
      alert("Please choose a smaller image (under 1MB) for this demo.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      setDaysData(prev => {
        const currentDay = prev[selectedDay] || { date: selectedDay, isPeriod: false };
        const currentPhotos = currentDay.photos || [];
        const newPhotos = [...currentPhotos, base64String];
        return {
          ...prev,
          [selectedDay]: {
            ...currentDay,
            date: selectedDay,
            hasPhoto: true,
            photos: newPhotos
          }
        };
      });
    };
    reader.readAsDataURL(file);
    // Reset input
    event.target.value = '';
  };

  const removePhoto = (photoIndex: number) => {
    if (!selectedDay) return;
    setDaysData(prev => {
        const currentDay = prev[selectedDay];
        if (!currentDay || !currentDay.photos) return prev;
        
        const newPhotos = currentDay.photos.filter((_, i) => i !== photoIndex);
        return {
            ...prev,
            [selectedDay]: {
                ...currentDay,
                photos: newPhotos,
                hasPhoto: newPhotos.length > 0
            }
        }
    })
  }

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setImportProgress("Reading file...");

    let newDaysCount = 0;
    let updatedDaysCount = 0;

    try {
      const text = await file.text();
      // Simplified parser for WhatsApp: [Date, Time] Name: Message
      const lines = text.split('\n');
      
      // Group logs by day
      const logsByDay: Record<string, string[]> = {};
      lines.forEach(line => {
        const dateMatch = line.match(/(\d{1,2})[\/\.](\d{1,2})[\/\.](\d{2,4})/);
        if (dateMatch) {
          let [_, d, m, y] = dateMatch;
          if (y.length === 2) y = `20${y}`;
          const dayKey = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
          if (!logsByDay[dayKey]) logsByDay[dayKey] = [];
          logsByDay[dayKey].push(line);
        }
      });

      const allDays = Object.keys(logsByDay).sort();
      const BATCH_SIZE = 5; // Process 5 days per API call
      
      // We'll process all days now, but in batches
      for (let i = 0; i < allDays.length; i += BATCH_SIZE) {
        const batchDays = allDays.slice(i, i + BATCH_SIZE);
        const batchInput: Record<string, string> = {};
        
        batchDays.forEach(day => {
          batchInput[day] = logsByDay[day].join('\n');
        });

        setImportProgress(`Merging ${i + 1}-${Math.min(i + BATCH_SIZE, allDays.length)} of ${allDays.length} days...`);

        try {
          const results = await analyzeBatchChatMood(batchInput);
          
          // Track stats
          results.forEach(res => {
            if (daysDataRef.current[res.date]?.mood) {
              updatedDaysCount++;
            } else {
              newDaysCount++;
            }
          });

          setDaysData(prev => {
            const next = { ...prev };
            results.forEach(res => {
              next[res.date] = {
                ...next[res.date],
                date: res.date,
                mood: res.mood as MoodType,
                chatSnippet: res.summary,
                // Preserve other fields
                isPeriod: next[res.date]?.isPeriod || false,
                note: next[res.date]?.note || '',
                hasPhoto: next[res.date]?.hasPhoto || false,
                photos: next[res.date]?.photos || []
              };
            });
            return next;
          });
        } catch (err) {
          console.error(`Batch analysis failed for days ${batchDays[0]}...`, err);
        }
      }
      
      alert(`Import complete! Merged successfully.\n\n• ${newDaysCount} new days added\n• ${updatedDaysCount} existing days updated`);
    } catch (e) {
      console.error(e);
      alert('Error processing file.');
    } finally {
      setIsImporting(false);
      setImportProgress("");
      // Reset input
      event.target.value = ''; 
    }
  };

  const runAnalysis = async () => {
    setIsAnalyzing(true);
    // Cast Object.values to DayData[] to fix "unknown" type inference errors
    const dataSummary = (Object.values(daysData) as DayData[])
      .filter(d => d.isPeriod || d.mood)
      .map(d => `Date: ${d.date}, Period: ${d.isPeriod}, Mood: ${d.mood}`)
      .join('\n');

    try {
      const result = await correlateCycleAndMood(dataSummary);
      setAnalysis(result);
    } catch (error) {
      console.error(error);
      alert('Analysis failed. Ensure you have provided enough data.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const chartData = useMemo(() => {
    // Cast Object.values to DayData[] to fix "unknown" type inference errors
    return (Object.values(daysData) as DayData[])
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30)
      .map(d => ({
        date: format(parseDate(d.date), 'MMM d'),
        tension: d.mood === MoodType.CONFLICT ? 4 : d.mood === MoodType.TENSE ? 3 : d.mood === MoodType.NEUTRAL ? 2 : 1,
        isPeriod: d.isPeriod ? 1 : 0
      }));
  }, [daysData]);

  return (
    <div className="min-h-screen pb-20 bg-pink-50 text-slate-800">
      {/* Header */}
      <header className="bg-white border-b border-pink-100 p-4 sticky top-0 z-30 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="bg-pink-500 p-2 rounded-xl text-white">
            <Heart size={24} fill="currentColor" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-pink-900 hidden md:block">Harmony Tracker</h1>
          <h1 className="text-xl font-bold tracking-tight text-pink-900 md:hidden">Harmony</h1>
        </div>
        <div className="flex gap-2">
          {installPrompt && (
             <button 
               onClick={handleInstallClick}
               className="bg-pink-500 text-white px-3 py-1.5 rounded-lg flex items-center gap-2 text-sm font-medium hover:bg-pink-600 transition-colors shadow-sm"
             >
               <Download size={16} />
               <span className="hidden sm:inline">Install</span>
             </button>
          )}
          
          <button 
             onClick={() => setShowHelp(true)}
             className="text-pink-400 p-2 hover:bg-pink-50 rounded-lg transition-colors"
             aria-label="Help & Install Info"
          >
             <HelpCircle size={20} />
          </button>

          <label 
            className={`cursor-pointer bg-white border border-pink-200 text-pink-600 px-3 py-1.5 rounded-lg flex items-center gap-2 transition-colors text-sm font-medium ${isImporting ? 'opacity-70 cursor-wait' : 'hover:bg-pink-50'}`}
          >
            {isImporting ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            <span className="hidden sm:inline">{isImporting && importProgress ? importProgress : 'Import Chats'}</span>
            <input type="file" className="hidden" accept=".txt" onChange={handleFileUpload} disabled={isImporting} />
          </label>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 space-y-6">
        {/* Help Modal */}
        {showHelp && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowHelp(false)}>
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative" onClick={e => e.stopPropagation()}>
              <button 
                onClick={() => setShowHelp(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
              
              <h3 className="text-xl font-bold text-pink-600 mb-4 flex items-center gap-2">
                <Heart size={20} />
                How to Install
              </h3>
              
              <div className="space-y-4 text-slate-600 text-sm">
                <p><strong>This is a Web App</strong> (PWA). You don't need to download a zip file or an APK.</p>
                
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                    <Download size={16} /> Android (Chrome)
                  </h4>
                  <p>Tap the <strong>three dots</strong> menu (top right) and select <strong>"Add to Home Screen"</strong> or <strong>"Install App"</strong>.</p>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <h4 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                    <Share size={16} /> iPhone (Safari)
                  </h4>
                  <p>Tap the <strong>Share</strong> button (bottom center) and scroll down to select <strong>"Add to Home Screen"</strong>.</p>
                </div>
                
                <p className="text-xs text-slate-400 italic mt-4">
                  Note: All data (photos, chats) is stored locally on your device for privacy. If you clear your browser cache, your data will be reset.
                </p>
              </div>
              
              <button 
                onClick={() => setShowHelp(false)}
                className="w-full bg-pink-500 text-white font-bold py-3 rounded-xl mt-6 hover:bg-pink-600"
              >
                Got it
              </button>
            </div>
          </div>
        )}

        {/* Calendar Section */}
        <section className="bg-white rounded-3xl shadow-xl overflow-hidden border border-pink-100 transition-all duration-300">
          <div className="p-6 bg-pink-500 text-white flex justify-between items-center relative">
            <div className="flex items-center gap-4">
              <button onClick={() => setCurrentDate(addMonths(currentDate, -1))} className="p-2 hover:bg-pink-400 rounded-full transition-colors">
                <ChevronLeft />
              </button>
              <h2 className="text-xl font-bold">{format(currentDate, 'MMMM yyyy')}</h2>
              <button onClick={() => setCurrentDate(addMonths(currentDate, 1))} className="p-2 hover:bg-pink-400 rounded-full transition-colors">
                <ChevronRight />
              </button>
            </div>
            
            <button 
              onClick={() => setIsQuickLogMode(!isQuickLogMode)}
              className={`
                flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all shadow-md
                ${isQuickLogMode ? 'bg-white text-pink-600 ring-2 ring-pink-200' : 'bg-pink-400/50 text-white hover:bg-pink-400'}
              `}
            >
              {isQuickLogMode ? <Check size={14}/> : <Droplet size={14}/>}
              {isQuickLogMode ? 'Done Editing' : 'Edit Cycle'}
            </button>
          </div>
          
          {isQuickLogMode && (
            <div className="bg-pink-100 text-pink-800 text-xs text-center py-2 font-bold border-b border-pink-200 animate-in fade-in slide-in-from-top-1">
              Tap any date to toggle period status
            </div>
          )}

          <div className="grid grid-cols-7 border-b border-pink-100 bg-pink-50">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(day => (
              <div key={day} className="py-3 text-center text-xs font-bold text-pink-400 uppercase tracking-widest">{day}</div>
            ))}
          </div>
          
          <div className="grid grid-cols-7">
            {days.map((day, i) => {
              const dateStr = format(day, 'yyyy-MM-dd');
              const data = daysData[dateStr];
              const isSelected = selectedDay === dateStr && !isQuickLogMode;
              const isToday = isSameDay(day, new Date());
              const isDifferentMonth = !isSameDay(getStartOfMonth(day), getStartOfMonth(currentDate));

              return (
                <div 
                  key={i} 
                  onClick={() => handleDayClick(day)}
                  className={`
                    relative h-24 md:h-32 p-1 border-r border-b border-pink-50 transition-all group
                    ${isQuickLogMode ? 'cursor-cell hover:bg-red-50' : 'cursor-pointer hover:bg-pink-50/50'}
                    ${isDifferentMonth ? 'opacity-30' : 'opacity-100'}
                    ${isSelected ? 'bg-pink-100/50' : ''}
                  `}
                >
                  <div className={`flex justify-between items-start mb-1`}>
                    <span className={`text-sm font-medium w-7 h-7 flex items-center justify-center rounded-full 
                      ${isToday ? 'bg-pink-500 text-white shadow-md' : 'text-slate-600'}
                    `}>
                      {format(day, 'd')}
                    </span>
                    {data?.isPeriod && <div className="w-3 h-3 bg-red-400 rounded-full shadow-sm animate-pulse" />}
                  </div>
                  
                  <div className="flex flex-wrap gap-1 mt-1">
                    {data?.mood && <MoodIcon mood={data.mood} />}
                    {data?.chatSnippet && <MessageSquare size={12} className="text-blue-400" />}
                    {data?.hasPhoto && <ImageIcon size={12} className="text-purple-400" />}
                  </div>

                  {data?.isPeriod && (
                    <div className="absolute inset-0 bg-red-100/10 pointer-events-none ring-1 ring-inset ring-red-200/50 transition-all" />
                  )}
                  
                  {isQuickLogMode && !data?.isPeriod && (
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-30 pointer-events-none">
                      <Droplet className="text-red-400" size={24} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Selected Day Details Panel */}
        {selectedDay && !isQuickLogMode && (
          <div className="bg-white rounded-2xl shadow-lg border border-pink-200 p-6 animate-in slide-in-from-bottom-4 duration-300">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="text-2xl font-bold text-slate-800">{format(parseDate(selectedDay), 'EEEE, MMMM do')}</h3>
                <p className="text-slate-500 text-sm">Review activity and cycle status</p>
              </div>
              <button 
                onClick={() => togglePeriod(selectedDay)}
                className={`px-4 py-2 rounded-xl text-sm font-bold transition-all shadow-sm ${
                  daysData[selectedDay]?.isPeriod 
                    ? 'bg-red-500 text-white ring-4 ring-red-100' 
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {daysData[selectedDay]?.isPeriod ? 'Period Logged' : 'Log Period'}
              </button>
            </div>

            <div className="grid md:grid-cols-2 gap-6 mt-6">
              <div className="space-y-4">
                <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                  <div className="flex items-center gap-2 mb-2">
                    <MessageSquare size={18} className="text-blue-600" />
                    <h4 className="font-semibold text-blue-900">Chat Context</h4>
                  </div>
                  {daysData[selectedDay]?.chatSnippet ? (
                    <p className="text-blue-800 text-sm italic">"{daysData[selectedDay].chatSnippet}"</p>
                  ) : (
                    <p className="text-blue-400 text-xs">No chat logs uploaded for this date.</p>
                  )}
                </div>
                
                <div className="bg-pink-50 p-4 rounded-xl border border-pink-100">
                  <div className="flex items-center gap-2 mb-2">
                    <ImageIcon size={18} className="text-pink-600" />
                    <h4 className="font-semibold text-pink-900">Photos</h4>
                  </div>
                  
                  <div className="flex flex-wrap gap-2">
                    {/* Existing Photos */}
                    {daysData[selectedDay]?.photos?.map((photo, idx) => (
                      <div key={idx} className="relative w-12 h-12 group">
                        <img src={photo} alt="Memory" className="w-full h-full object-cover rounded-lg border border-pink-200" />
                        <button 
                          onClick={() => removePhoto(idx)}
                          className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}

                    {/* Upload Button */}
                    <label className="w-12 h-12 rounded-lg border-2 border-dashed border-pink-200 flex items-center justify-center text-pink-300 hover:text-pink-500 hover:border-pink-400 transition-colors cursor-pointer bg-white/50">
                      <Plus size={20} />
                      <input type="file" className="hidden" accept="image/*" onChange={handlePhotoUpload} />
                    </label>
                    
                    {(!daysData[selectedDay]?.photos || daysData[selectedDay]?.photos?.length === 0) && (
                        <p className="text-pink-400 text-xs self-center">Upload memories</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col">
                 <h4 className="font-semibold text-slate-700 mb-2">Daily Notes</h4>
                 <textarea 
                    className="flex-1 w-full bg-white border border-slate-200 rounded-lg p-3 text-sm focus:ring-2 focus:ring-pink-400 focus:outline-none min-h-[100px]"
                    placeholder="Record any arguments, special events or emotions..."
                    value={daysData[selectedDay]?.note || ''}
                    onChange={(e) => setDaysData(prev => ({
                      ...prev,
                      [selectedDay]: { ...prev[selectedDay], note: e.target.value, date: selectedDay }
                    }))}
                 />
              </div>
            </div>
          </div>
        )}

        {/* AI Correlation Section */}
        <section className="bg-white rounded-3xl shadow-xl overflow-hidden border border-purple-100">
          <div className="p-6 bg-gradient-to-r from-purple-600 to-indigo-600 text-white flex justify-between items-center">
            <div className="flex items-center gap-3">
              <BrainCircuit size={28} />
              <div>
                <h2 className="text-xl font-bold">Deep Insights Analysis</h2>
                <p className="text-purple-100 text-xs">AI pattern recognition between cycle and mood</p>
              </div>
            </div>
            <button 
              onClick={runAnalysis}
              disabled={isAnalyzing || Object.keys(daysData).length < 5}
              className="bg-white text-purple-600 px-6 py-2 rounded-xl font-bold hover:bg-purple-50 disabled:opacity-50 transition-all shadow-lg flex items-center gap-2"
            >
              {isAnalyzing ? 'Thinking...' : 'Generate Report'}
            </button>
          </div>

          <div className="p-6">
            {!analysis && !isAnalyzing && (
              <div className="text-center py-10">
                <AlertCircle className="mx-auto text-slate-300 mb-2" size={40} />
                <p className="text-slate-500">Log at least 5 days of data to generate a correlation report.</p>
              </div>
            )}

            {isAnalyzing && (
              <div className="flex flex-col items-center py-12 space-y-4">
                <div className="w-12 h-12 border-4 border-purple-200 border-t-purple-600 rounded-full animate-spin"></div>
                <p className="text-purple-600 font-medium animate-pulse text-center">
                  Gemini is correlating chat history and cycle logs...<br/>
                  <span className="text-xs text-slate-400">Performing deep reasoning analysis</span>
                </p>
              </div>
            )}

            {analysis && (
              <div className="animate-in fade-in zoom-in duration-500">
                <div className="grid md:grid-cols-3 gap-6 mb-8">
                  <div className="md:col-span-2">
                     <h3 className="text-lg font-bold text-slate-800 mb-2">Patterns Found</h3>
                     <p className="text-slate-600 leading-relaxed text-sm bg-slate-50 p-4 rounded-xl border border-slate-100">
                       {analysis.summary}
                     </p>
                  </div>
                  <div className="bg-purple-50 rounded-2xl p-6 border border-purple-100 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-bold text-purple-400 uppercase tracking-widest mb-1">Correlation Score</span>
                    <span className="text-5xl font-black text-purple-600">{analysis.correlationLevel}%</span>
                    <div className="w-full bg-purple-200 h-2 rounded-full mt-4 overflow-hidden">
                      <div className="bg-purple-600 h-full" style={{ width: `${analysis.correlationLevel}%` }}></div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-slate-800">Recommendations for Harmony</h3>
                  <div className="grid md:grid-cols-3 gap-4">
                    {analysis.recommendations.map((rec, idx) => (
                      <div key={idx} className="bg-white border border-pink-100 p-4 rounded-xl shadow-sm hover:shadow-md transition-shadow">
                        <div className="w-8 h-8 bg-pink-100 text-pink-600 rounded-lg flex items-center justify-center font-bold mb-3">{idx + 1}</div>
                        <p className="text-slate-700 text-sm leading-snug">{rec}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Visual Trends Chart */}
        <section className="bg-white rounded-3xl shadow-xl p-6 border border-pink-100">
          <div className="flex items-center gap-2 mb-6">
            <CalendarIcon size={20} className="text-pink-500" />
            <h2 className="text-xl font-bold text-slate-800">Visual Trends (Last 30 Days)</h2>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis hide domain={[0, 5]} />
                <Tooltip 
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                  cursor={{ stroke: '#f472b6', strokeWidth: 2 }}
                />
                <Legend iconType="circle" wrapperStyle={{ paddingTop: '20px' }} />
                <Line 
                  name="Tension Level" 
                  type="monotone" 
                  dataKey="tension" 
                  stroke="#ec4899" 
                  strokeWidth={3} 
                  dot={{ r: 4, fill: '#ec4899' }}
                  activeDot={{ r: 8 }}
                />
                <Line 
                  name="Period active" 
                  type="stepAfter" 
                  dataKey="isPeriod" 
                  stroke="#f87171" 
                  strokeWidth={2} 
                  fill="#fee2e2" 
                  strokeDasharray="5 5"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 flex justify-between text-xs text-slate-400">
             <span>Tension 4 = Conflict, 3 = Tense, 2 = Neutral, 1 = Positive</span>
             <span>Dashed line indicates logged cycle days</span>
          </div>
        </section>
      </main>

      {/* Floating Action Button for Mobile Quick Log */}
      <div className="fixed bottom-6 right-6 md:hidden">
        <button 
          onClick={() => setSelectedDay(format(new Date(), 'yyyy-MM-dd'))}
          className="w-14 h-14 bg-pink-500 rounded-full shadow-2xl text-white flex items-center justify-center hover:scale-110 active:scale-95 transition-transform"
        >
          <CalendarIcon size={24} />
        </button>
      </div>
    </div>
  );
};

export default App;
