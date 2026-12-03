import './index.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(<App />);
}
if(import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE !== 'true' && 'serviceWorker' in navigator){
 window.addEventListener('load',()=>{void navigator.serviceWorker.register('/offline-worker.js').catch(()=>{/* online application remains available */});});
}
