import React from 'react';
import ReactDOM from 'react-dom/client';
import { NotebookLMApp } from './NotebookLMApp';
import './styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotebookLMApp />
  </React.StrictMode>,
);
