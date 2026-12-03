/**
 * NFT Solana par l'API DAS (`getAssetsByOwner`).
 *
 * Réécrit après relevé réel (`helius-das-live.json`) :
 *   - DAS n'existe que chez Helius (et quelques fournisseurs) ; le RPC public
 *     Solana et Ankr la refusent. L'erreur était avalée et l'écran affirmait
 *     « aucun NFT ». Sans fournisseur DAS, on le DIT (`NftUnavailableError`) ;
 *   - la « collection » affichée était l'adresse brute du groupe, en base58 ;
 *     on prend son nom (`showCollectionMetadata`) ;
 *   - l'image d'origine (ipfs, arweave, SVG) passe par l'aperçu en cache de
 *     Helius (`cdn_uri`) ;
 *   - le spam — plus de la moitié du relevé — est écarté (`nftSpam.ts`).
 */
import { withTimeout } from '../chains/net';
import type { ChainConfig } from '../chains/types';
import { displayableImage, type NftItem } from './alchemyNft';
import { isSpamNft } from './nftSpam';
import { parseTraits } from './traits';

const TIMEOUT = 15_000;

/** Aucun fournisseur capable de lister les NFT de ce réseau (clé absente). */
export class NftUnavailableError extends Error {
  constructor(chain: string) {
    super(`nft-unavailable:${chain}`);
    this.name = 'NftUnavailableError';
  }
}

interface DasAsset {
  id?: string;
  /** `MplCoreCollection`, `V1_COLLECTION`… : une collection n'est pas un NFT à afficher. */
  interface?: string;
  burnt?: boolean;
  compression?: { compressed?: boolean };
  grouping?: { group_key?: string; group_value?: string; collection_metadata?: { name?: string | null } }[];
  content?: { json_uri?: string; metadata?: { name?: string | null; attributes?: unknown }; links?: { image?: string | null }; files?: { uri?: string; cdn_uri?: string; mime?: string }[] };
}

const isCollection = (a: DasAsset) => /collection/i.test(a.interface ?? '');

export function parseDasNfts(json: unknown): NftItem[] {
  const items = (json as { result?: { items?: DasAsset[] } } | null)?.result?.items;
  if (!Array.isArray(items)) return [];
  const out: NftItem[] = [];
  for (const a of items) {
    if (!a?.id || a.burnt || isCollection(a)) continue;
    const name = (a.content?.metadata?.name ?? '').trim();
    const group = a.grouping?.find((g) => g.group_key === 'collection');
    const collection = (group?.collection_metadata?.name ?? '').trim();
    if (isSpamNft({ name, collection, compressed: !!a.compression?.compressed })) continue;
    const file = a.content?.files?.[0];
    // Repli si l'aperçu ne se charge pas ; un SVG passe par sa conversion PNG d'abord (le téléphone ne décode pas le SVG).
    const svg = /svg/i.test(file?.mime ?? '');
    const original = [a.content?.links?.image, file?.uri].map((u) => (u ? displayableImage(u, svg) : ''));
    const [image = '', ...images] = (svg ? [...original, file?.cdn_uri ?? ''] : [file?.cdn_uri ?? '', ...original]).filter((u, i, xs) => u && xs.indexOf(u) === i);
    if (!name && !image) continue;
    const traits = parseTraits(a.content?.metadata?.attributes);
    out.push({
      contract: group?.group_value || a.id,
      tokenId: a.id,
      name: name || collection || `${a.id.slice(0, 4)}…${a.id.slice(-4)}`,
      collection,
      image,
      ...(images.length ? { images } : {}),
      url: `https://solscan.io/token/${a.id}`,
      ...(traits.length ? { traits } : {}),
      ...(a.compression?.compressed ? { compressed: true } : {}),
    });
  }
  return out;
}

export async function getSolanaNfts(chain: ChainConfig, address: string): Promise<NftItem[]> {
  // Helius en direct (clé locale) ou par le relais Kalyx (`…/rpc/helius`, clé côté serveur, DAS autorisé).
  const rpc = chain.rpcUrls.find((u) => u.includes('helius-rpc.com')) ?? chain.rpcUrls.find((u) => /\/rpc\/helius$/.test(u));
  if (!rpc) throw new NftUnavailableError(chain.id);
  const res = await withTimeout(
    fetch(rpc, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'kalyx-nfts',
        method: 'getAssetsByOwner',
        params: { ownerAddress: address, page: 1, limit: 100, displayOptions: { showFungible: false, showCollectionMetadata: true } },
      }),
    }),
    TIMEOUT,
    () => new Error('timeout'),
  );
  const json = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (!json?.result) throw new Error(`DAS: ${json?.error?.message ?? res.status}`);
  const nfts = parseDasNfts(json);
  await fillMissingImages(nfts, json);
  return nfts;
}

/**
 * Image absente côté DAS : l'indexeur n'a pas (encore) relu les métadonnées,
 * par exemple un NFT frappé quand son serveur ne répondait pas. On lit
 * nous-mêmes le JSON (HTTPS seulement, 12 au plus, 5 s chacun).
 */
export async function fillMissingImages(nfts: NftItem[], json: unknown): Promise<void> {
  const items = (json as { result?: { items?: DasAsset[] } } | null)?.result?.items ?? [];
  const uri = new Map(items.map((a) => [a.id, a.content?.json_uri ?? ''] as const));
  const todo = nfts.filter((n) => !n.image && /^https:\/\//.test(uri.get(n.tokenId) ?? '')).slice(0, 12);
  await Promise.all(
    todo.map(async (n) => {
      try {
        const res = await withTimeout(fetch(uri.get(n.tokenId)!), 5_000, () => new Error('timeout'));
        const meta = (await res.json()) as { image?: unknown };
        if (typeof meta?.image === 'string' && /^(https|ipfs|ar):\/\//.test(meta.image)) n.image = displayableImage(meta.image, /\.svg($|\?)/i.test(meta.image));
      } catch {
        /* reste sans image : la carte affiche le nom */
      }
    }),
  );
}
