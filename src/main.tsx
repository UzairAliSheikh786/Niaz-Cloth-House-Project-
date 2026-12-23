import { createRoot } from 'react-dom/client';
import { initAppUpdater } from './utils/appUpdater';
import App from './App.tsx';
import './index.css';

// Register Service Worker & enable automatic PWA/version synchronization
initAppUpdater();

createRoot(document.getElementById('root')!).render(<App />);

