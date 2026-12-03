import { ApiPortal } from './components/ApiPortal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { ToastProvider } from './contexts/ToastContext';
export function App(){return <ToastProvider><AppErrorBoundary><ApiPortal/></AppErrorBoundary></ToastProvider>;}
