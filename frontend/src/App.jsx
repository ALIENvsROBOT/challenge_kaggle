import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import UploadModal from './components/UploadModal';
import DashboardPage from './pages/Dashboard/DashboardPage';
import ConfigurationPage from './pages/Settings/ConfigurationPage';
import PatientDirectory from './pages/DataIngestion/PatientDirectory';
import { ingestMedicalRecord, autoProvisionApiKey } from './services/api';

/**
 * MedGemma Bridge - Main Application Component
 */
function App() {
  const [activeNav, setActiveNav] = useState('dashboard');
  const [isSubmittingUpload, setIsSubmittingUpload] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [time, setTime] = useState(new Date().toLocaleTimeString());
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const handleGlobalSearch = (term) => {
    setGlobalSearch(term);
    if (term && activeNav !== 'ingestion') {
        setActiveNav('ingestion');
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date().toLocaleTimeString()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-provision key on startup
  useEffect(() => {
    autoProvisionApiKey().then(key => {
        if (key) console.log("System API Key Validated:", key.id);
    });
  }, []);

  const handleStartProcess = async (patientId, files) => {
    setUploadError('');
    setIsSubmittingUpload(true);

    // Get or Provision API Key
    let activeKeyObj = await autoProvisionApiKey();
    
    // RETRY LOGIC: If provisioning returned null (maybe due to network race)
    // or if we suspect the key might be stale, try one more time.
    if (!activeKeyObj) {
        console.log("Retrying API Key Provisioning...");
        activeKeyObj = await autoProvisionApiKey();
    }

    if (!activeKeyObj) {
        const error = new Error("Failed to obtain a valid API key from the backend.");
        setUploadError(error.message);
        setIsSubmittingUpload(false);
        throw error;
    }
    const activeKey = activeKeyObj.key;

    try {
        if (files.length === 0) {
             throw new Error("No files selected");
        }

        const result = await ingestMedicalRecord(patientId, files, activeKey);
        setRefreshTrigger(prev => prev + 1);
        setShowUploadModal(false);
        setActiveNav('dashboard');
        return result;
    } catch (error) {
        setUploadError(error.message);
        throw error;
    } finally {
        setIsSubmittingUpload(false);
    }
  };

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden font-sans relative">
      <UploadModal 
        show={showUploadModal} 
        onClose={() => {
          setShowUploadModal(false);
          setUploadError('');
        }}
        onStartProcess={handleStartProcess} 
        isSubmitting={isSubmittingUpload}
        submissionError={uploadError}
      />

      <Sidebar activeNav={activeNav} setActiveNav={setActiveNav} />

      <main className="flex-1 flex flex-col relative overflow-hidden">
        <div className="absolute top-[-20%] left-[20%] w-[500px] h-[500px] bg-primary/20 rounded-full blur-[120px] pointer-events-none"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-accent/10 rounded-full blur-[120px] pointer-events-none"></div>

        <Header time={time} onSearch={handleGlobalSearch} />
 
        {activeNav === 'settings' ? (
           <ConfigurationPage />
        ) : activeNav === 'ingestion' ? (
           <div className="flex-1 p-8 h-full overflow-hidden">
             <PatientDirectory refreshTrigger={refreshTrigger} initialSearchTerm={globalSearch} />
           </div>
        ) : (
          <DashboardPage 
            onUploadClick={() => {
              setUploadError('');
              setShowUploadModal(true);
            }} 
            isSubmittingUpload={isSubmittingUpload}
            refreshTrigger={refreshTrigger}
          />
        )}
      </main>
    </div>
  );
}

export default App;
