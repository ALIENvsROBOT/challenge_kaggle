import React, { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import { 
  FileText, 
  Activity, 
  AlertOctagon, 
  Clock3,
  ShieldCheck, 
  LoaderCircle,
  CheckCircle2, 
  ChevronRight,
  Clock
} from 'lucide-react';
import FHIRViewer from '../../components/FHIRViewer/FHIRViewer';

const formatTimeAgo = (dateString) => {
  if (!dateString) return 'Pending update';
  const now = new Date();
  const timeString = dateString.endsWith('Z') ? dateString : `${dateString}Z`;
  const past = new Date(timeString);
  const diffInSecs = Math.floor((now - past) / 1000);
  
  if (diffInSecs < 60) return `Just now`;
  const diffInMins = Math.floor(diffInSecs / 60);
  if (diffInMins < 60) return `${diffInMins}m ago`;
  const diffInHours = Math.floor(diffInMins / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  return past.toLocaleDateString();
};

const STATUS_META = {
  queued: {
    icon: Clock3,
    iconClass: 'bg-amber-500/10 text-amber-300',
    pillClass: 'bg-amber-500/5 border-amber-500/20 text-amber-300',
    label: 'Queued',
  },
  processing: {
    icon: LoaderCircle,
    iconClass: 'bg-cyan-500/10 text-cyan-300',
    pillClass: 'bg-cyan-500/5 border-cyan-500/20 text-cyan-300',
    label: 'Processing',
  },
  completed: {
    icon: ShieldCheck,
    iconClass: 'bg-emerald-500/10 text-emerald-500',
    pillClass: 'bg-emerald-500/5 border-emerald-500/20 text-emerald-500',
    label: 'Processed',
  },
  failed: {
    icon: AlertOctagon,
    iconClass: 'bg-red-500/10 text-red-500',
    pillClass: 'bg-red-500/5 border-red-500/20 text-red-500',
    label: 'Failed',
  },
};

const RecentActivity = ({ submissions = [], loading = false, onRefresh }) => {
  const [selectedSubmission, setSelectedSubmission] = useState(null);

  useEffect(() => {
    setSelectedSubmission(prev => {
      if (!prev) return null;
      const updated = submissions.find(item => item.id === prev.id);
      return updated || prev;
    });
  }, [submissions]);

  return (
    <>
      <div className="glass-card rounded-3xl flex flex-col overflow-hidden h-full min-h-0">
        <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between bg-white/5">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <FileText size={18} className="text-accent" />
            Recent Patient Sessions
          </h3>
          <button className="text-xs text-primary hover:text-primary/80 transition-colors">View Full Archive</button>
        </div>
        
        <div className="flex-1 min-h-0 overflow-auto p-3 custom-scrollbar">
          {loading && submissions.length === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground/50 text-sm">
                  <Activity className="animate-spin mr-2" size={16} /> Loading records...
              </div>
          ) : submissions.length === 0 ? (
              <div className="h-full flex items-center justify-center text-muted-foreground/30 text-sm">
                  No records found in database
              </div>
          ) : submissions.map((item) => {
            const meta = STATUS_META[item.status] || STATUS_META.processing;
            const StatusIcon = meta.icon;
            const canOpenViewer = item.status === 'completed';

            return (
            <div
              key={item.id}
              onClick={() => canOpenViewer && setSelectedSubmission(item)}
              className={`group flex items-center justify-between p-4 rounded-2xl transition-all border border-transparent ${
                canOpenViewer
                  ? 'hover:bg-white/5 cursor-pointer hover:border-white/5'
                  : 'bg-white/[0.02] cursor-default'
              }`}
            >
              <div className="flex items-center gap-4">
                <div className={`p-3 rounded-2xl ${meta.iconClass}`}>
                  <StatusIcon size={20} className={item.status === 'processing' ? 'animate-spin' : ''} />
                </div>
                <div className="overflow-hidden">
                  <h4 className="font-medium text-white group-hover:text-primary transition-colors truncate max-w-[200px]">{item.filename || 'Unknown Record'}</h4>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                    <span className="font-mono text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded">{item.patient_id}</span>
                    <span className="w-1 h-1 rounded-full bg-white/20"></span>
                    <span className="flex items-center gap-1"><Clock size={10}/> {formatTimeAgo(item.updated_at || item.created_at)}</span>
                  </div>
                  {item.status_message && (
                    <p className="mt-2 text-xs text-muted-foreground truncate max-w-[280px]">
                      {item.status_message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className={`text-xs px-3 py-1.5 rounded-full border flex items-center gap-1.5 ${meta.pillClass}`}>
                  {item.status === 'completed' && <CheckCircle2 size={12} />}
                  {meta.label}
                </div>
                <ChevronRight size={16} className={`transition-colors ${canOpenViewer ? 'text-muted-foreground/50 group-hover:text-white' : 'text-muted-foreground/20'}`} />
              </div>
            </div>
          )})}
        </div>
      </div>

      <AnimatePresence>
        {selectedSubmission && (
          <FHIRViewer 
            data={selectedSubmission} 
            onClose={() => setSelectedSubmission(null)} 
            onRefresh={onRefresh}
          />
        )}
      </AnimatePresence>
    </>
  );
};

export default RecentActivity;
