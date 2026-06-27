import React from 'react';
import ReactDOM from 'react-dom/client';
import { PhotoAlbumApp } from './PhotoAlbumApp';
import './styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PhotoAlbumApp />
  </React.StrictMode>,
);
