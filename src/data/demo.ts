import type { HomeResponse, Playlist, Track } from '../types/music'

const art = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=720&q=85`
export const demoTracks: Track[] = [
  { id:'d1', title:'Midnight City Lights', artist:'Astra Vale', album:'Afterglow', artwork:art('photo-1519608487953-e999c86e7455'), duration:218, provider:'Audius', playable:true, mood:'Electronic' },
  { id:'d2', title:'Velvet Skies', artist:'Mira Sol', album:'Soft Focus', artwork:art('photo-1470225620780-dba8ba36b745'), duration:194, provider:'Jamendo', playable:true, mood:'Chill' },
  { id:'d3', title:'Slow Motion', artist:'The Northern Lines', album:'Parallel', artwork:art('photo-1516280440614-37939bbacd81'), duration:242, provider:'Audius', playable:true, mood:'Indie' },
  { id:'d4', title:'Blue Hour', artist:'Kairo', album:'Blue Hour', artwork:art('photo-1519608487953-e999c86e7455'), duration:205, provider:'Jamendo', playable:true, mood:'Ambient' },
  { id:'d5', title:'Golden', artist:'June Harper', album:'Open Roads', artwork:art('photo-1470252649378-9c29740c9fa8'), duration:231, provider:'Audius', playable:true, mood:'Acoustic' },
  { id:'d6', title:'Weightless', artist:'NOVA/8', album:'Orbit', artwork:art('photo-1462331940025-496dfbfc7564'), duration:263, provider:'Audius', playable:true, mood:'Electronic' },
  { id:'d7', title:'After the Rain', artist:'Eden West', album:'Somewhere', artwork:art('photo-1500530855697-b586d89ba3ee'), duration:187, provider:'Jamendo', playable:true, mood:'Indie' },
  { id:'d8', title:'Neon Bloom', artist:'Sora', album:'Bloom', artwork:art('photo-1519608487953-e999c86e7455'), duration:211, provider:'YouTube', playable:false, externalUrl:'https://www.youtube.com/', mood:'Electronic' },
  { id:'d9', title:'The Quiet Between', artist:'Mira Sol', album:'Soft Focus', artwork:art('photo-1470225620780-dba8ba36b745'), duration:224, provider:'Spotify', playable:false, externalUrl:'https://open.spotify.com/', mood:'Chill' },
]
export const demoPlaylists: Playlist[] = [
  { id:'p1', name:'Late Night Frequencies', description:'For the hours that belong to you.', artwork:art('photo-1519608487953-e999c86e7455'), trackCount:28, tracks:demoTracks.slice(0,4) },
  { id:'p2', name:'Soft Focus', description:'A softer place to land.', artwork:art('photo-1470225620780-dba8ba36b745'), trackCount:34, tracks:demoTracks.slice(1,5) },
  { id:'p3', name:'New Perspective', description:'Fresh sounds, new directions.', artwork:art('photo-1462331940025-496dfbfc7564'), trackCount:19, tracks:demoTracks.slice(3,7) },
  { id:'p4', name:'Indie Discoveries', description:'Independent voices worth hearing.', artwork:art('photo-1516280440614-37939bbacd81'), trackCount:42, tracks:demoTracks.slice(2,6) },
]
export const demoHome: HomeResponse = {
  featured: [demoTracks[0],demoTracks[1],demoTracks[5]],
  recentlyPlayed: [demoTracks[2],demoTracks[4],demoTracks[1],demoTracks[6]],
  madeForYou: demoPlaylists,
  trending: demoTracks.slice(0,7),
}