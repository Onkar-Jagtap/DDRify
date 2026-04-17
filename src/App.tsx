import { useState, useRef } from 'react';
import { GoogleGenAI, Type } from '@google/genai';
import { 
  FileText, ThermometerSun, CheckCircle2, AlertTriangle, RefreshCw, 
  UploadCloud, Settings, Database, Eye, Image as ImageIcon, CheckCircle, Flame, Droplets, ArrowRight, Download, Printer
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import * as htmlToImage from 'html-to-image';
import { jsPDF } from 'jspdf';

function cn(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

const SYSTEM_PROMPT = `You are the core AI engine for an Applied AI Builder tasks explicitly designed to convert technical inspection data into a structured, client-ready Detailed Diagnostic Report (DDR).

Your task is to read and logically combine two input sources:
1. Inspection Report (contains site observations, issues)
2. Thermal Report (contains temp readings, thermal findings)

## CRITICAL RULES (STRICT COMPLIANCE REQUIRED)
* Use ONLY the provided input data.
* DO NOT invent, assume, or hallucinate any information.
* Avoid duplicate points. Make the report clear, client-friendly, and free of unnecessary technical jargon.
* Logically merge both reports (visual inspection findings combined with thermal anomalies for the exact same area).
* Fill out the structured schema perfectly, simulating the exact sections of a professional DDR: Introduction, General Info, Visual Observations, Analysis & Suggestions, and Limitations.
* EXTRACT ALL RELEVANT IMAGES: Extract textual observations and relevant images directly from the documents (e.g., "IMAGE 1", "Photo 1"). Place them in the 'thermalImages' and 'visualImages' arrays directly INSIDE the specific 'Area' object they belong to. Do not place visuals globally.
* For the Visual Observations section, categorize inputs into "Negative Side Inputs" (e.g., dampness, seepage below floor, leakage) and "Positive Side Inputs" (e.g., tile gaps, cracks, plumbing issues, substrate condition) based on standard waterproofing terminology.

Generate JSON strictly following the requested schema. Provide standard boilerplate text (e.g., limitations/tools) if the document heavily implies but omits minor structural details, but DO NOT invent damage or client specifics.`;

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    introduction: {
      type: Type.OBJECT,
      properties: {
        background: { type: Type.STRING },
        objective: { type: Type.STRING },
        scope: { type: Type.STRING },
        toolsUsed: { type: Type.ARRAY, items: { type: Type.STRING } }
      }
    },
    generalInfo: {
      type: Type.OBJECT,
      properties: {
        clientDetails: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { label: {type: Type.STRING}, value: {type: Type.STRING} } } },
        siteDescription: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { label: {type: Type.STRING}, value: {type: Type.STRING} } } }
      }
    },
    visualObservations: {
      type: Type.OBJECT,
      properties: {
        sourcesOfLeakageSummary: { type: Type.STRING },
        areas: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              areaName: { type: Type.STRING },
              negativeInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
              positiveInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
              thermalImages: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { id: {type: Type.STRING}, description: {type: Type.STRING} } } },
              visualImages: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { id: {type: Type.STRING}, description: {type: Type.STRING} } } }
            }
          }
        }
      }
    },
    analysisSuggestions: {
      type: Type.OBJECT,
      properties: {
        therapies: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { title: {type: Type.STRING}, description: {type: Type.STRING} } } },
        delayedActionPossibilities: { type: Type.STRING },
        summaryTable: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { pointNo: {type: Type.STRING}, impactedAreaNegative: {type: Type.STRING}, exposedAreaPositive: {type: Type.STRING} } } }
      }
    },
    limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
    missingInfo: { type: Type.ARRAY, items: { type: Type.STRING } },
    conflicts: { type: Type.ARRAY, items: { type: Type.STRING } },
    aiReasoning: { type: Type.STRING }
  }
};

type DDRReport = {
  introduction: {
    background: string;
    objective: string;
    scope: string;
    toolsUsed: string[];
  };
  generalInfo: {
    clientDetails: Array<{label: string, value: string}>;
    siteDescription: Array<{label: string, value: string}>;
  };
  visualObservations: {
    sourcesOfLeakageSummary: string;
    areas: Array<{
      areaName: string;
      negativeInputs: string[];
      positiveInputs: string[];
      thermalImages?: Array<{id: string, description: string}>;
      visualImages?: Array<{id: string, description: string}>;
    }>;
  };
  analysisSuggestions: {
    therapies: Array<{title: string, description: string}>;
    delayedActionPossibilities: string;
    summaryTable: Array<{pointNo: string, impactedAreaNegative: string, exposedAreaPositive: string}>;
  };
  limitations: string[];
  missingInfo: string[];
  conflicts: string[];
  aiReasoning: string;
};

const LoadingSteps = [
  "Parsing Documents...",
  "Extracting Observations...",
  "Merging Reports...",
  "Detecting Conflicts...",
  "Generating DDR..."
];

const fileToGenerativePart = async (file: File) => {
  const base64EncodedDataPromise = new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise as string, mimeType: file.type },
  };
};

export default function App() {
  const [inspectionFiles, setInspectionFiles] = useState<File[]>([]);
  const [thermalFiles, setThermalFiles] = useState<File[]>([]);
  const [report, setReport] = useState<DDRReport | null>(null);
  
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState('');
  
  // Smart Controls state
  const [tone, setTone] = useState('Professional');
  const [severityMode, setSeverityMode] = useState('Standard');
  
  const [isDraggingInspection, setIsDraggingInspection] = useState(false);
  const [isDraggingThermal, setIsDraggingThermal] = useState(false);
  
  const reportRef = useRef<HTMLDivElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent, type: 'inspection' | 'thermal') => {
    e.preventDefault();
    e.stopPropagation();
    if (type === 'inspection') {
      setIsDraggingInspection(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        setInspectionFiles(prev => [...prev, ...Array.from(e.dataTransfer.files)]);
      }
    } else {
      setIsDraggingThermal(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        setThermalFiles(prev => [...prev, ...Array.from(e.dataTransfer.files)]);
      }
    }
  };

  const handleDownload = async () => {
    if (!report || !reportRef.current) return;
    
    // Switch cursor immediately to show progress
    document.body.style.cursor = 'wait';
    
    try {
      const element = reportRef.current;
      const clonedElement = element.cloneNode(true) as HTMLElement;
      
      const container = document.createElement('div');
      container.style.position = 'absolute';
      container.style.left = '-9999px';
      container.style.top = '0';
      container.style.width = '210mm'; // Fixed A4 width
      
      // Make sure the cloned element renders for export explicitly
      clonedElement.classList.add('pdf-export-mode');
      
      container.appendChild(clonedElement);
      document.body.appendChild(container);
      
      // Wait for layout rendering of cloned DOM
      await new Promise(resolve => setTimeout(resolve, 300));
      
      const pdf = new jsPDF({
        unit: 'pt',
        format: 'a4',
        orientation: 'portrait'
      });
      
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      
      // We will parse components by explicit page breaking or huge block structures
      // For the most accurate slicing, we iterate through the top level children of the report container container.
      const reportChildren = Array.from(clonedElement.children) as HTMLElement[];
      
      let currentY = 40; // Starts with a small top margin padding for the PDF.
      
      for (let i = 0; i < reportChildren.length; i++) {
        const child = reportChildren[i];
        
        // Skip hidden elements, Conflicts & Missing Info since it has no-print
        if (window.getComputedStyle(child).display === 'none' || child.classList.contains('no-print')) continue;
        
        // Render child to image
        const dataUrl = await htmlToImage.toPng(child, { 
          quality: 1.0, 
          backgroundColor: '#ffffff',
          pixelRatio: 2 // High res
        });
        
        const imgProps = pdf.getImageProperties(dataUrl);
        const childHeightInPdf = (imgProps.height * pdfWidth) / imgProps.width;
        
        // If the child requires a page break naturally, OR if it doesn't fit on the page, bump to new page.
        if (child.classList.contains('print-page-break') || (currentY + childHeightInPdf > pageHeight - 40 && currentY > 40)) {
           pdf.addPage();
           currentY = 40; // Reset with margin
        }
        
        pdf.addImage(dataUrl, 'PNG', 0, currentY, pdfWidth, childHeightInPdf);
        
        // Advance cursor explicitly adding a spacing gap (roughly equivalent to the gap-8 container padding originally visually)
        currentY += childHeightInPdf + 20; 
      }
      
      pdf.save('Detailed_Diagnostic_Report.pdf');
      
      document.body.removeChild(container);
    } catch (e) {
      console.error("PDF Generation error", e);
      alert('Error generating PDF.');
    } finally {
      document.body.style.cursor = 'default';
    }
  };

  const handleGenerate = async () => {
    if (inspectionFiles.length === 0 && thermalFiles.length === 0) {
      setError('Please provide at least one report file to generate the DDR.');
      return;
    }
    
    setError('');
    setLoading(true);
    setLoadingStep(0);
    setReport(null);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const inspectionParts = await Promise.all(inspectionFiles.map(fileToGenerativePart));
      const thermalParts = await Promise.all(thermalFiles.map(fileToGenerativePart));
      
      const promptParts: any[] = [
        ...inspectionParts,
        ...thermalParts,
        { text: `\n\nGenerate the final Detailed Diagnostic Report now in JSON format. Mode: ${tone}, Severity Focus: ${severityMode}.` }
      ];
      
      // Simulate Loader Pipeline
      const interval = setInterval(() => {
        setLoadingStep(prev => (prev < 4 ? prev + 1 : prev));
      }, 1500);

      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: { parts: promptParts },
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseSchema: responseSchema,
        }
      });
      
      clearInterval(interval);
      setLoadingStep(4);
      
      if (response.text) {
        try {
          const parsed: DDRReport = JSON.parse(response.text);
          setReport(parsed);
        } catch (parseError) {
          console.error("JSON Parsing Error:", parseError, response.text);
          throw new Error('Failed to parse AI response. The model may have returned invalid JSON.');
        }
      } else {
        throw new Error('AI returned an empty response. Please check the uploaded files and try again.');
      }
    } catch (err: any) {
      console.error("Generation Error:", err);
      // Improved error message mapping
      let errorMessage = err.message || 'An error occurred while generating the report.';
      if (errorMessage.includes('API_KEY')) {
        errorMessage = 'Invalid or missing API Key. Please fix your configuration.';
      } else if (errorMessage.toLowerCase().includes('quota') || errorMessage.toLowerCase().includes('limit')) {
        errorMessage = 'API quota exceeded. Please try again later.';
      }
      setError(errorMessage);
    } finally {
      setLoading(false);
      setLoadingStep(0);
    }
  };

  const removeFile = (type: 'inspection' | 'thermal', index: number) => {
    if (type === 'inspection') setInspectionFiles(prev => prev.filter((_, i) => i !== index));
    else setThermalFiles(prev => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="min-h-screen text-white flex flex-col items-stretch lg:flex-row p-4 lg:p-6 gap-6 relative z-10 overflow-hidden">
      
      {/* Left Panel: Upload & Controls */}
      <div className="w-full lg:w-[420px] flex flex-col gap-6 shrink-0 z-20 no-print">
        
        {/* Brand Header */}
        <div className="glass-panel p-6 rounded-2xl flex flex-col gap-2 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-purple"></div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center">
              <Database className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">DDRify <span className="text-primary font-bold">Pro</span></h1>
              <p className="text-xs text-subtext uppercase tracking-wider font-semibold">AI-Powered Diagnostic Intelligence</p>
            </div>
          </div>
        </div>

        {/* Upload Panels */}
        <div className="glass-panel p-1 rounded-2xl flex flex-col flex-1 gap-4 overflow-y-auto scrollbar-thin">
          <div className="p-4 flex flex-col gap-4">
            {/* Inspection */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold tracking-wide pointer-events-none">
                <FileText className="w-4 h-4 text-primary" />
                INSPECTION DATA
              </div>
              <label 
                onDragOver={(e) => { handleDragOver(e); setIsDraggingInspection(true); }}
                onDragLeave={() => setIsDraggingInspection(false)}
                onDrop={(e) => handleDrop(e, 'inspection')}
                className={cn(
                  "flex flex-col items-center justify-center w-full h-24 rounded-xl cursor-pointer transition-all duration-300 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05),0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden relative group border",
                  isDraggingInspection ? "bg-primary/20 border-primary" : "bg-black/20 hover:bg-black/40 border-white/10 hover:border-primary/50"
                )}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
                <UploadCloud className={cn("w-6 h-6 mb-1 relative z-10 transition-transform", isDraggingInspection ? "text-primary scale-110" : "text-primary/80 group-hover:text-primary")} />
                <span className="text-xs font-medium text-white/80 relative z-10">{isDraggingInspection ? 'Drop Files Here' : 'Upload or Drag Inspection Files'}</span>
                <span className="text-[10px] text-white/40 mt-0.5 relative z-10">PDF, JPG, PNG, TXT</span>
                <input type="file" multiple accept="application/pdf,image/*,.txt" className="hidden" onChange={(e) => {
                  if(e.target.files) setInspectionFiles(prev => [...prev, ...Array.from(e.target.files || [])]);
                }} />
              </label>
              {inspectionFiles.length > 0 && (
                <div className="flex flex-col gap-2 pt-1 border border-primary/20 rounded-lg p-2 bg-black/20">
                  <span className="text-[10px] text-primary font-bold uppercase tracking-widest pl-1">Inspection Files Uploaded:</span>
                  <div className="flex flex-wrap gap-2">
                    {inspectionFiles.map((file, i) => (
                      <div key={i} className="flex items-center gap-1 px-2 py-1 bg-primary/10 border border-primary/30 rounded-md text-[10px] shadow-sm">
                        <FileText className="w-3 h-3 text-primary" />
                        <span className="truncate max-w-[150px] font-medium text-white/90">{file.name}</span>
                        <button onClick={() => removeFile('inspection', i)} className="hover:text-white ml-2 text-primary opacity-80 hover:opacity-100">&times;</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Thermal */}
            <div className="space-y-2 mt-2">
              <div className="flex items-center gap-2 text-sm font-semibold tracking-wide pointer-events-none">
                <ThermometerSun className="w-4 h-4 text-danger" />
                THERMAL DATA
              </div>
              <label 
                onDragOver={(e) => { handleDragOver(e); setIsDraggingThermal(true); }}
                onDragLeave={() => setIsDraggingThermal(false)}
                onDrop={(e) => handleDrop(e, 'thermal')}
                className={cn(
                  "flex flex-col items-center justify-center w-full h-24 rounded-xl cursor-pointer transition-all duration-300 shadow-[inset_0_1px_1px_rgba(255,255,255,0.05),0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden relative group border",
                  isDraggingThermal ? "bg-danger/20 border-danger" : "bg-black/20 hover:bg-black/40 border-white/10 hover:border-danger/50"
                )}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-danger/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
                <UploadCloud className={cn("w-6 h-6 mb-1 relative z-10 transition-transform", isDraggingThermal ? "text-danger scale-110" : "text-danger/80 group-hover:text-danger")} />
                <span className="text-xs font-medium text-white/80 relative z-10">{isDraggingThermal ? 'Drop Files Here' : 'Upload or Drag Thermal Files'}</span>
                <span className="text-[10px] text-white/40 mt-0.5 relative z-10">PDF, JPG, PNG, TXT</span>
                <input type="file" multiple accept="application/pdf,image/*,.txt" className="hidden" onChange={(e) => {
                  if(e.target.files) setThermalFiles(prev => [...prev, ...Array.from(e.target.files || [])]);
                }} />
              </label>
              {thermalFiles.length > 0 && (
                <div className="flex flex-col gap-2 pt-1 border border-danger/20 rounded-lg p-2 bg-black/20">
                  <span className="text-[10px] text-danger font-bold uppercase tracking-widest pl-1">Thermal Files Uploaded:</span>
                  <div className="flex flex-wrap gap-2">
                    {thermalFiles.map((file, i) => (
                      <div key={i} className="flex items-center gap-1 px-2 py-1 bg-danger/10 border border-danger/30 rounded-md text-[10px] shadow-sm">
                        <ThermometerSun className="w-3 h-3 text-danger" />
                        <span className="truncate max-w-[150px] font-medium text-white/90">{file.name}</span>
                        <button onClick={() => removeFile('thermal', i)} className="hover:text-white ml-2 text-danger opacity-80 hover:opacity-100">&times;</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Smart Controls */}
        <div className="glass-panel p-5 rounded-2xl flex flex-col gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-subtext uppercase tracking-wider">
            <Settings className="w-4 h-4" />
            Smart Controls
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select 
              value={tone} 
              onChange={e => setTone(e.target.value)}
              className="bg-black/30 border border-white/10 rounded-lg p-2.5 text-xs focus:outline-none focus:border-primary text-white/90"
            >
              <option>Professional</option>
              <option>Technical</option>
              <option>Client-Friendly</option>
            </select>
            <select 
              value={severityMode} 
              onChange={e => setSeverityMode(e.target.value)}
              className="bg-black/30 border border-white/10 rounded-lg p-2.5 text-xs focus:outline-none focus:border-primary text-white/90"
            >
              <option>Standard</option>
              <option>Strict (Pessimistic)</option>
              <option>Lenient</option>
            </select>
          </div>
        </div>

        {/* Errors */}
        <AnimatePresence>
          {error && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
              className="glass-panel border-danger/40 bg-danger/10 p-4 rounded-xl flex gap-3 text-sm"
            >
              <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
              <p className="text-danger/90">{error}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Generate Button */}
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="relative overflow-hidden w-full group rounded-2xl p-[1px] transition-transform active:scale-[0.98]"
        >
          <span className="absolute inset-0 bg-gradient-to-r from-primary to-purple opacity-70 group-hover:opacity-100 transition-opacity"></span>
          <div className="relative bg-[#0B0F1A]/80 backdrop-blur-md rounded-[15px] px-6 py-4 flex items-center justify-center gap-2 transition-all group-hover:bg-transparent">
            {loading ? (
              <RefreshCw className="w-5 h-5 animate-spin text-white" />
            ) : (
              <>
                <UploadCloud className="w-5 h-5 text-white" />
                <span className="font-semibold tracking-wide text-white">Generate DDR Pipeline</span>
              </>
            )}
          </div>
        </button>

      </div>


      {/* Right Panel: Output & Displays */}
      <div className="flex-1 flex flex-col gap-6 z-20 min-w-0">
        
        {loading ? (
          <div className="flex-1 glass-panel rounded-3xl flex flex-col items-center justify-center p-12">
             <div className="relative w-32 h-32 mb-12">
                <svg className="animate-spin w-full h-full text-white/5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" fill="none"></circle>
                  <path className="opacity-100 fill-primary" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                <div className="absolute inset-0 flex items-center justify-center text-primary font-bold text-xl">
                  {Math.round((loadingStep / 4) * 100)}%
                </div>
             </div>
             
             <div className="space-y-4 w-64">
               {LoadingSteps.map((step, idx) => (
                 <motion.div 
                   key={step}
                   initial={{ opacity: 0.3 }}
                   animate={{ opacity: loadingStep >= idx ? 1 : 0.3, x: loadingStep === idx ? 10 : 0 }}
                   className={cn("flex items-center gap-3 text-sm font-medium", loadingStep === idx ? "text-primary" : "text-subtext")}
                 >
                   {loadingStep > idx ? <CheckCircle className="w-4 h-4 text-emerald-400" /> : <div className="w-4 h-4 rounded-full border-2 border-current opacity-50" />}
                   {step}
                 </motion.div>
               ))}
             </div>
          </div>
        ) : report ? (
          <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="flex-1 flex flex-col gap-4 overflow-y-auto overflow-x-hidden p-1 shadow-inner scrollbar-thin">
            
            {/* Top Insights Bar */}
            <div className="glass-panel p-4 rounded-2xl flex flex-wrap gap-4 items-center justify-between shadow-lg sticky top-0 z-50 print:hidden">
              <div className="flex gap-6 items-center flex-wrap">
                <div className="flex flex-col">
                   <span className="text-[10px] text-subtext uppercase tracking-widest">Total Observations</span>
                   <span className="text-2xl font-bold font-sans text-white">
                     {(report.visualObservations?.areas?.reduce((acc, a) => acc + (a.negativeInputs?.length || 0) + (a.positiveInputs?.length || 0), 0)) || 0}
                   </span>
                </div>
                <div className="w-px h-8 bg-white/10 hidden md:block"></div>
                <div className="flex flex-col">
                   <span className="text-[10px] text-subtext uppercase tracking-widest">Missing Info</span>
                   <span className="text-2xl font-bold font-sans text-warning">{report.missingInfo?.length || 0}</span>
                </div>
                <div className="w-px h-8 bg-white/10 hidden md:block"></div>
                <div className="flex flex-col">
                   <span className="text-[10px] text-subtext uppercase tracking-widest">Conflicts</span>
                   <span className="text-2xl font-bold font-sans text-danger">{report.conflicts?.length || 0}</span>
                </div>
                <div className="w-px h-8 bg-white/10 hidden lg:block"></div>
                <div className="flex flex-col">
                   <span className="text-[10px] text-subtext uppercase tracking-widest">Completeness</span>
                   <span className="text-2xl font-bold font-sans text-emerald-400">
                      {Math.max(0, 100 - ((report.missingInfo?.length || 0) * 5 + (report.conflicts?.length || 0) * 5))}%
                   </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center shrink-0 gap-3 no-print">
                 <button 
                    onClick={handleDownload} 
                    className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-bold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 shadow-lg"
                 >
                    <Download className="w-4 h-4" />
                    Download PDF Report
                 </button>
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 w-full relative">
                  <div ref={reportRef} className="flex flex-col gap-8 bg-white text-gray-900 mx-auto max-w-[210mm] w-[210mm] min-h-[297mm] p-10 print:p-0 print:shadow-none print:mx-0 shadow-lg border border-gray-200">
                    
                    {/* Detailed Diagnosis Report Cover/Header */}
                    <div className="border-b-4 border-amber-500 pb-8 pt-10 flex flex-col items-start justify-center">
                       <h1 className="text-4xl font-black tracking-tight text-gray-900 mb-2 uppercase">Detailed Diagnosis Report</h1>
                       <div className="text-sm font-bold text-gray-500 uppercase tracking-widest mt-2">{new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</div>
                    </div>

                    {/* Table of Contents */}
                    <div className="print-page-break">
                      <h2 className="text-2xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">Table of Contents</h2>
                      <div className="space-y-3 font-medium text-sm text-gray-700">
                        <div className="flex justify-between items-center"><span className="uppercase font-bold text-gray-900">SECTION 1 INTRODUCTION</span></div>
                        <div className="flex justify-between items-center pl-6"><span>1.1 BACKGROUND</span></div>
                        <div className="flex justify-between items-center pl-6"><span>1.2 OBJECTIVE OF THE HEALTH ASSESSMENT</span></div>
                        <div className="flex justify-between items-center pl-6"><span>1.3 SCOPE OF WORK</span></div>
                        <div className="flex justify-between items-center pl-6"><span>1.4 TOOLS USED DURING VISUAL INSPECTION</span></div>
                        
                        <div className="flex justify-between items-center mt-4"><span className="uppercase font-bold text-gray-900">SECTION 2 GENERAL INFORMATION</span></div>
                        <div className="flex justify-between items-center pl-6"><span>2.1 CLIENT & INSPECTION DETAILS</span></div>
                        <div className="flex justify-between items-center pl-6"><span>2.2 DESCRIPTION OF SITE</span></div>
                        
                        <div className="flex justify-between items-center mt-4"><span className="uppercase font-bold text-gray-900">SECTION 3 VISUAL OBSERVATION AND READINGS</span></div>
                        <div className="flex justify-between items-center pl-6"><span>3.1 SOURCES OF LEAKAGE EXACT POSITION OR UNIT NO</span></div>
                        
                        <div className="flex justify-between items-center mt-4"><span className="uppercase font-bold text-gray-900">SECTION 4 ANALYSIS & SUGGESTIONS</span></div>
                        <div className="flex justify-between items-center pl-6"><span>4.1 ACTIONS REQUIRED & SUGGESTED THERAPIES</span></div>
                        <div className="flex justify-between items-center pl-6"><span>4.2 FURTHER POSSIBILITIES DUE TO DELAYED ACTION</span></div>
                        <div className="flex justify-between items-center pl-6"><span>4.3 SUMMARY TABLE</span></div>
                        
                        <div className="flex justify-between items-center mt-4"><span className="uppercase font-bold text-gray-900">SECTION 5 LIMITATION AND PRECAUTION NOTE</span></div>
                      </div>
                    </div>

                    {/* SECTION 1: INTRODUCTION */}
                    <div className="print-page-break pt-8">
                      <h2 className="text-xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">SECTION 1 INTRODUCTION</h2>
                      <div className="space-y-6">
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">1.1 Background:</h3>
                          <p className="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">{report.introduction?.background || 'Not Available'}</p>
                        </div>
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">1.2 Objective of the Health Assessment</h3>
                          <p className="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">{report.introduction?.objective || 'Not Available'}</p>
                        </div>
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">1.3 Scope of Work:</h3>
                          <p className="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">{report.introduction?.scope || 'Not Available'}</p>
                        </div>
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">1.4 Tools Used During Visual Inspection</h3>
                          <ul className="list-disc list-inside ml-2 space-y-1">
                            {report.introduction?.toolsUsed?.map((tool, i) => <li key={i} className="text-sm text-gray-700">{tool}</li>)}
                          </ul>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 2: GENERAL INFORMATION */}
                    <div className="print-page-break pt-8">
                      <h2 className="text-xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">SECTION 2 GENERAL INFORMATION</h2>
                      <div className="space-y-8">
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-4 uppercase text-gray-800">2.1 Client & Inspection Details</h3>
                          <div className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
                            <table className="w-full text-left text-sm">
                               <tbody className="divide-y divide-gray-200">
                                 {report.generalInfo?.clientDetails?.map((detail, idx) => (
                                   <tr key={idx} className="hover:bg-gray-100">
                                      <td className="px-4 py-3 font-bold text-gray-900 w-1/3">{detail.label}</td>
                                      <td className="px-4 py-3 text-gray-700">{detail.value}</td>
                                   </tr>
                                 ))}
                               </tbody>
                            </table>
                          </div>
                        </div>
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-4 uppercase text-gray-800">2.2 Description of Site</h3>
                           <div className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
                            <table className="w-full text-left text-sm">
                               <tbody className="divide-y divide-gray-200">
                                 {report.generalInfo?.siteDescription?.map((detail, idx) => (
                                   <tr key={idx} className="hover:bg-gray-100">
                                      <td className="px-4 py-3 font-bold text-gray-900 w-1/3">{detail.label}</td>
                                      <td className="px-4 py-3 text-gray-700">{detail.value}</td>
                                   </tr>
                                 ))}
                               </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* SECTION 3: VISUAL OBSERVATION AND READINGS */}
                    <div className="print-page-break pt-8">
                      <h2 className="text-xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">SECTION 3 VISUAL OBSERVATION AND READINGS</h2>
                      <div className="space-y-6">
                        <div>
                          <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">3.1 Sources of Leakage Exact Position Or Unit No:</h3>
                          <h4 className="text-sm font-bold tracking-wide mb-2 mt-4 ml-4 text-gray-700">3.1.1 SUMMARY</h4>
                          <p className="text-gray-700 leading-relaxed text-sm ml-4 mb-6 whitespace-pre-wrap">{report.visualObservations?.sourcesOfLeakageSummary || 'Not Available'}</p>
                        </div>
                        
                        {report.visualObservations?.areas?.map((area, idx) => (
                          <div key={idx} className={cn("mb-8 border-l-2 border-gray-200 pl-4 py-2", (area.thermalImages?.length || area.visualImages?.length) ? "print-page-break pt-8" : "")}>
                             <h3 className="text-md font-bold tracking-wide mb-4 text-primary uppercase">OBSERVATIONS FOR: {area.areaName}</h3>
                             
                             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                               <div className="bg-red-50 border border-red-100 rounded-xl p-5">
                                 <h4 className="text-sm font-bold text-red-600 uppercase tracking-wider mb-3 flex items-center gap-2">
                                   Negative Side Inputs
                                 </h4>
                                 <ul className="space-y-2">
                                    {area.negativeInputs?.map((f, i) => <li key={i} className="text-sm text-gray-800">• {f}</li>)}
                                    {(!area.negativeInputs || area.negativeInputs.length === 0) && <li className="text-sm text-gray-400 italic">None reported</li>}
                                 </ul>
                               </div>
                               <div className="bg-green-50 border border-green-100 rounded-xl p-5">
                                 <h4 className="text-sm font-bold text-green-600 uppercase tracking-wider mb-3 flex items-center gap-2">
                                   Positive Side Inputs
                                 </h4>
                                 <ul className="space-y-2">
                                    {area.positiveInputs?.map((f, i) => <li key={i} className="text-sm text-gray-800">• {f}</li>)}
                                    {(!area.positiveInputs || area.positiveInputs.length === 0) && <li className="text-sm text-gray-400 italic">None reported</li>}
                                 </ul>
                               </div>
                             </div>

                             {/* Area Specific Images */}
                             {(area.thermalImages?.length > 0 || area.visualImages?.length > 0) && (
                               <div className="mt-6 flex flex-col gap-6">
                                 {area.thermalImages && area.thermalImages.length > 0 && (
                                   <div>
                                     <h4 className="text-xs font-bold tracking-wide mb-3 text-red-600 uppercase">Thermal References (-ve side inputs)</h4>
                                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                       {area.thermalImages.map((ref, i) => (
                                         <div key={i} className="relative rounded-xl border border-red-200 overflow-hidden bg-red-50/30 p-2 flex flex-col gap-2">
                                           <div className="w-full aspect-video bg-white/50 rounded flex flex-col items-center justify-center border border-dashed border-red-200 shrink-0 relative overflow-hidden text-center p-4">
                                             <span className="text-red-300 font-bold uppercase tracking-widest text-lg">{ref.id}</span>
                                           </div>
                                           <p className="text-xs font-mono text-center font-bold px-2 truncate text-gray-900" title={ref.id}>{ref.id}</p>
                                           <p className="text-xs text-gray-700 text-center px-1 mb-1">{ref.description}</p>
                                         </div>
                                       ))}
                                     </div>
                                   </div>
                                 )}

                                 {area.visualImages && area.visualImages.length > 0 && (
                                   <div>
                                     <h4 className="text-xs font-bold tracking-wide mb-3 text-green-600 uppercase">Visual References (+ve side inputs)</h4>
                                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                       {area.visualImages.map((ref, i) => (
                                         <div key={i} className="relative rounded-xl border border-green-200 overflow-hidden bg-green-50/30 p-2 flex flex-col gap-2">
                                           <div className="w-full aspect-video bg-white/50 rounded flex flex-col items-center justify-center border border-dashed border-green-200 shrink-0 relative overflow-hidden text-center p-4">
                                              <span className="text-green-300 font-bold uppercase tracking-widest text-lg">{ref.id}</span>
                                           </div>
                                           <p className="text-xs font-mono text-center font-bold px-2 truncate text-gray-900" title={ref.id}>{ref.id}</p>
                                           <p className="text-xs text-gray-700 text-center px-1 mb-1">{ref.description}</p>
                                         </div>
                                       ))}
                                     </div>
                                   </div>
                                 )}
                               </div>
                             )}

                          </div>
                        ))}
                      </div>
                    </div>

                    {/* SECTION 4: ANALYSIS & SUGGESTIONS */}
                    <div className="print-page-break pt-8">
                      <h2 className="text-xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">SECTION 4 ANALYSIS & SUGGESTIONS</h2>
                      <div className="space-y-8">
                        <div>
                           <h3 className="text-md font-bold tracking-wide mb-4 uppercase text-gray-800">4.1 ACTIONS REQUIRED & SUGGESTED THERAPIES</h3>
                           <div className="space-y-4">
                             {report.analysisSuggestions?.therapies?.map((therapy, i) => (
                               <div key={i} className="bg-gray-50 border border-gray-200 p-4 rounded-lg">
                                  <h4 className="font-bold text-sm mb-2 text-gray-900">{therapy.title}</h4>
                                  <p className="text-sm text-gray-700">{therapy.description}</p>
                               </div>
                             ))}
                           </div>
                        </div>

                        <div>
                           <h3 className="text-md font-bold tracking-wide mb-2 uppercase text-gray-800">4.2 FURTHER POSSIBILITIES DUE TO DELAYED ACTION</h3>
                           <p className="text-sm text-gray-700">{report.analysisSuggestions?.delayedActionPossibilities}</p>
                        </div>
                        
                        <div>
                           <h3 className="text-md font-bold tracking-wide mb-4 uppercase text-gray-800">4.3 SUMMARY TABLE</h3>
                           <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                            <table className="w-full text-left text-sm border-collapse">
                               <thead className="bg-gray-100 text-xs uppercase text-gray-700">
                                 <tr>
                                   <th className="px-4 py-3 font-bold border-b border-gray-200 text-center">Point No</th>
                                   <th className="px-4 py-3 font-bold border-b border-gray-200 bg-red-50 border-l border-gray-200">Impacted area (-ve side)</th>
                                   <th className="px-4 py-3 font-bold border-b border-gray-200 bg-green-50 border-l border-gray-200">Exposed area (+ve side)</th>
                                 </tr>
                               </thead>
                               <tbody className="divide-y divide-gray-200">
                                 {report.analysisSuggestions?.summaryTable?.map((row, idx) => (
                                   <tr key={idx} className="hover:bg-gray-50">
                                      <td className="px-4 py-3 font-medium text-center text-gray-900">{row.pointNo}</td>
                                      <td className="px-4 py-3 text-gray-700 text-xs border-l border-gray-200">{row.impactedAreaNegative}</td>
                                      <td className="px-4 py-3 text-gray-700 text-xs border-l border-gray-200">{row.exposedAreaPositive}</td>
                                   </tr>
                                 ))}
                               </tbody>
                            </table>
                          </div>
                        </div>

                      </div>
                    </div>

                    {/* SECTION 5: LIMITATIONS */}
                    <div className="print-page-break pt-8">
                      <h2 className="text-xl font-bold tracking-wide mb-6 uppercase border-b-2 border-amber-500 pb-2 text-gray-900">SECTION 5 LIMITATION AND PRECAUTION NOTE</h2>
                      <div className="space-y-4">
                        {report.limitations?.map((note, i) => (
                          <p key={i} className="text-sm text-gray-700 leading-relaxed text-justify">{note}</p>
                        ))}
                        {(!report.limitations || report.limitations.length === 0) && (
                          <p className="text-sm text-gray-400 italic">Standard limitations and conditions apply to this inspection.</p>
                        )}
                      </div>
                    </div>

                    {/* Conflicts & Missing Info (AI Highlights) */}
                    {(report.conflicts?.length > 0 || report.missingInfo?.length > 0) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6 no-print">
                        {report.conflicts?.length > 0 && (
                          <div className="bg-red-50 p-5 rounded-2xl border-l-2 border-l-red-500">
                            <h3 className="text-sm font-bold text-red-600 mb-3 flex items-center gap-2"><Flame className="w-4 h-4"/> Conflicts Identified</h3>
                            <ul className="space-y-2">
                              {report.conflicts.map((c, i) => <li key={i} className="text-xs text-gray-800 leading-snug break-words">• {c}</li>)}
                            </ul>
                          </div>
                        )}
                        {report.missingInfo?.length > 0 && (
                          <div className="bg-amber-50 p-5 rounded-2xl border-l-2 border-l-amber-500">
                            <h3 className="text-sm font-bold text-amber-600 mb-3 flex items-center gap-2"><AlertTriangle className="w-4 h-4"/> Missing Information</h3>
                            <ul className="space-y-2">
                              {report.missingInfo.map((m, i) => <li key={i} className="text-xs text-gray-800 leading-snug break-words">• {m}</li>)}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                    
                  </div>
            </div>
          </motion.div>
        ) : (
          <div className="flex-1 glass-panel rounded-2xl flex flex-col items-center justify-center text-center p-8 opacity-60 pointer-events-none">
            <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-4 border border-white/10">
              <Database className="w-6 h-6 text-subtext" />
            </div>
            <h3 className="text-lg font-semibold mb-2">No Data Processed</h3>
            <p className="text-sm text-subtext max-w-[280px]">Provide inspection and thermal data to generate intelligent, actionable diagnostics.</p>
          </div>
        )}
      </div>

    </div>
  );
}

