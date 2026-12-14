import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Landing from './Landing';
import './landing.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{window.location.pathname === '/app' || window.location.pathname.startsWith('/app/') ? <App /> : <Landing />}</React.StrictMode>,
);
