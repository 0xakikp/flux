import { apiPost } from '../client.js';
import { renderDownloadCard } from './downloads.js';

/**
 * `direct`: connect to peers directly. Torrents cannot go through Tor or a proxy, so when Tor is
 * the default for new downloads the engine adds one only with this choice.
 */
export async function addTorrent(url: string, direct = false): Promise<void> {
  const download = await apiPost('/api/v1/torrents/add', { magnet: url, ...(direct ? { useTor: false } : {}) });
  console.log();
  renderDownloadCard(download, '✓ Torrent Added');
  console.log();
}
