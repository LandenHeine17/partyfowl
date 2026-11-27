import { createRoot } from 'react-dom/client';
import '@fontsource/lilita-one';
import '@fontsource-variable/nunito';
import './styles.css';
import { HostApp } from './host/HostApp.tsx';
import { PlayerApp } from './player/PlayerApp.tsx';
import { RecordPage } from './tools/RecordPage.tsx';
import { VoicesPage } from './tools/VoicesPage.tsx';

const path = location.pathname;
const page = path.startsWith('/host')
  ? { cls: 'is-host', el: <HostApp /> }
  : path.startsWith('/voices')
    ? { cls: 'is-tool', el: <VoicesPage /> }
    : path.startsWith('/record')
      ? { cls: 'is-tool', el: <RecordPage /> }
      : { cls: 'is-player', el: <PlayerApp /> };

document.body.classList.add(page.cls);
createRoot(document.getElementById('root')!).render(page.el);
