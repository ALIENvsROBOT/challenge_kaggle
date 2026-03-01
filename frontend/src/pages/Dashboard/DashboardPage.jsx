import React from 'react';
import { Upload, Activity } from 'lucide-react';
import StatsGrid from './StatsGrid';
import SessionStatusPanel from './SessionStatusPanel';
import RecentActivity from './RecentActivity';
import { fetchSubmissions, getStoredApiKeys } from '../../services/api';

const DashboardPage = ({ onUploadClick, isSubmittingUpload, refreshTrigger }) => {
  const [activeCount, setActiveCount] = React.useState(0);
  const [sessions, setSessions] = React.useState([]);
  const [loadingSessions, setLoadingSessions] = React.useState(true);

  const loadSessions = React.useCallback(async () => {
    try {
      const keys = getStoredApiKeys();
      if (keys.length === 0) {
        setSessions([]);
        setActiveCount(0);
        return;
      }

      const data = await fetchSubmissions(keys[0].key, 20);
      setSessions(data);
      setActiveCount(data.filter(item => item.status === 'queued' || item.status === 'processing').length);
    } catch (error) {
      console.error("Failed to load dashboard sessions:", error);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  React.useEffect(() => {
    loadSessions();
    const interval = setInterval(loadSessions, 4000);
    return () => clearInterval(interval);
  }, [loadSessions, refreshTrigger]);

  const heroMessage = activeCount > 0
    ? `${activeCount} active ingestion session${activeCount !== 1 ? 's are' : ' is'} currently running.`
    : 'No active ingestion sessions. The pipeline is ready for the next upload.';

  return (
    <div className="flex-1 overflow-auto p-8 space-y-6 custom-scrollbar">
      {/* Hero Section */}
      <div className="flex flex-col xl:flex-row items-start xl:items-end justify-between gap-6">
        <div className="max-w-2xl"> 
          <h1 className="text-4xl font-bold text-white mb-2 leading-tight">
            Good evening, <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-emerald-200">Dr. Gowtham Sridhar</span>
          </h1>
          <p className="text-muted-foreground text-lg">
            The system is ready. <span className="text-white font-medium">{heroMessage}</span>
          </p>
        </div>
        
        <button 
          onClick={onUploadClick}
          className="group relative px-8 py-4 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-lg shadow-primary/25 transition-all active:scale-95 flex items-center gap-3"
        >
          <div className="absolute inset-0 bg-white/20 rounded-full blur opacity-0 group-hover:opacity-100 transition-opacity"></div>
          {isSubmittingUpload ? <Activity className="animate-spin" size={20} /> : <Upload size={20} />}
          <span>{isSubmittingUpload ? 'Queueing Session...' : activeCount > 0 ? 'Queue Another Session' : 'Upload Patient Records'}</span>
        </button>
      </div>

      <StatsGrid />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 min-h-[500px]">
        <SessionStatusPanel sessions={sessions} loading={loadingSessions} />
        <RecentActivity submissions={sessions} loading={loadingSessions} onRefresh={loadSessions} />
      </div>
    </div>
  );
};

export default DashboardPage;
