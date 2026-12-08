import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../environments/environment';
import {
  AiReply, CollectAdmin, CollectLanguage, CollectProfile, CollectReviewItem, CollectSentence, CollectStats,
  AccessLog, BirthRecord, ImpactStats, UssdReply, Child, CommunityTask, Content, Conversation, JourneyPhase, Message, ParentDashboard, ProDashboard,
  Referral, Reminder, RequestKind, ServiceRequest, Step, Structure, User, PrivacyInfo, Video, VoicePhrase, VoiceGift, Localities, Patient,
  SlotSuggestions, StructureReview, StructureReviews,
} from './models';

type Params = Record<string, string | number | boolean | undefined | null>;

/** Code secret du participant à « Prêter ma voix », gardé dans ce navigateur. */
export const COLLECT_KEY = 'nk-collect';

function toParams(p: Params = {}): HttpParams {
  let params = new HttpParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
  return params;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  private get<T>(path: string, params?: Params) {
    return this.http.get<T>(`${this.base}/${path}`, { params: toParams(params) });
  }

  // tableau de bord
  parentDashboard() { return this.get<ParentDashboard>('dashboard/'); }
  proDashboard() { return this.get<ProDashboard>('dashboard/'); }
  journeyTemplate() { return this.get<JourneyPhase[]>('journey-template/'); }
  structures(p: Params = {}) { return this.get<Structure[]>('structures/', p); }

  // famille
  children() { return this.get<Child[]>('children/'); }
  addChild(body: Partial<Child>) { return this.http.post<Child>(`${this.base}/children/`, body); }
  updateChild(id: number, body: Partial<Child>) { return this.http.patch<Child>(`${this.base}/children/${id}/`, body); }
  /** Signaler un déménagement : les structures qui suivent le profil sont prévenues. */
  moveChild(id: number, body: { country: string; ville?: string; commune: string; quartier: string; moved_on?: string | null; note?: string }) {
    return this.http.post<Child & { informed: string[] }>(`${this.base}/children/${id}/move/`, body);
  }
  localities() { return this.get<Localities>('localities/'); }
  patients() { return this.get<Patient[]>('patients/'); }
  endFollowUp(childId: number, message: string) { return this.http.post<{ ended: boolean; child: string }>(`${this.base}/patients/${childId}/end/`, { message }); }
  /** Créneaux libres (sans chevauchement, battement compris) pour un rendez-vous avec une patiente. */
  patientSlots(childId: number, p: { date?: string; duration?: number } = {}) { return this.get<SlotSuggestions>(`patients/${childId}/slots/`, p); }
  // notes et avis sur les établissements de santé
  structureReviews(id: number) { return this.get<StructureReviews>(`structures/${id}/reviews/`); }
  saveReview(id: number, body: { rating: number; comment: string }) { return this.http.post<StructureReview>(`${this.base}/structures/${id}/reviews/`, body); }
  deleteReview(id: number) { return this.http.delete<void>(`${this.base}/structures/${id}/reviews/`); }
  adminReviews() { return this.get<StructureReview[]>('admin/reviews/'); }
  adminReview(id: number, action: 'hide' | 'show') { return this.http.post<StructureReview>(`${this.base}/admin/reviews/${id}/${action}/`, {}); }
  deleteChild(id: number) { return this.http.delete<void>(`${this.base}/children/${id}/`); }
  /** « Mon bébé est né » : le suivi de grossesse devient le profil de l'enfant. */
  declareBirth(id: number, body: { birth_date: string; first_name?: string; other_babies?: string[] }) {
    return this.http.post<Child & { twins?: Child[] }>(`${this.base}/children/${id}/declare_birth/`, body);
  }

  privacyInfo() { return this.http.get<PrivacyInfo>(`${this.base}/privacy/`); }
  /** Suivis arrêtés par la famille (ils n'apparaissent plus ailleurs). */
  closedChildren() { return this.get<Child[]>('children/', { closed: 1 }); }
  stopChild(id: number) { return this.http.post<Child>(`${this.base}/children/${id}/stop/`, {}); }
  resumeChild(id: number) { return this.http.post<Child>(`${this.base}/children/${id}/resume/`, {}); }
  // deuxième parent
  inviteParent(id: number) { return this.http.post<{ code: string; expires_at: string }>(`${this.base}/children/${id}/invite/`, {}); }
  joinChild(code: string) { return this.http.post<Child>(`${this.base}/children/join/`, { code }); }
  unshareChild(id: number) { return this.http.post<void>(`${this.base}/children/${id}/unshare/`, {}); }

  steps(child?: number) { return this.get<Step[]>('steps/', { child }); }
  addStep(body: Record<string, unknown>) { return this.http.post<Step>(`${this.base}/steps/`, body); }
  updateStep(id: number, body: Record<string, unknown>) { return this.http.patch<Step>(`${this.base}/steps/${id}/`, body); }
  deleteStep(id: number) { return this.http.delete<void>(`${this.base}/steps/${id}/`); }
  /** expected_date : date vue par la famille. Si le professionnel l'a déplacée entre-temps (action faite hors connexion),
   *  le serveur refuse l'action (409) : la décision du professionnel l'emporte. */
  confirmPresence(id: number, expected_date?: string | null) {
    return this.http.post<Step>(`${this.base}/steps/${id}/confirm_presence/`, expected_date ? { expected_date } : {});
  }
  /** Événement passé non confirmé : fait, non effectué ou nouveau rendez-vous demandé. */
  regularize(id: number, body: { outcome: 'done' | 'not_done' | 'reschedule'; reason?: string; want_new?: boolean; expected_date?: string | null }) {
    return this.http.post<Step & { request: ServiceRequest | null }>(`${this.base}/steps/${id}/regularize/`, body);
  }

  reminders(child?: number) { return this.get<Reminder[]>('reminders/', { child }); }
  markReminder(id: number, is_read: boolean) { return this.http.patch<Reminder>(`${this.base}/reminders/${id}/`, { is_read }); }
  readAllReminders() { return this.http.post<{ updated: number }>(`${this.base}/reminders/read_all/`, {}); }

  // contenus
  contents(p: Params = {}) { return this.get<Content[]>('contents/', p); }
  createContent(body: Partial<Content>) { return this.http.post<Content>(`${this.base}/contents/`, body); }
  askAi(question: string, child: number | undefined, history: { question: string; answer: string }[]) {
    return this.http.post<AiReply>(`${this.base}/assistant/`, { question, child, history });
  }
  videos(audience?: 'ENFANT' | 'GROSSESSE') { return this.get<Video[]>('videos/', audience ? { audience } : {}); }
  addVideo(body: Partial<Video>) { return this.http.post<Video>(`${this.base}/videos/`, body); }
  deleteVideo(id: number) { return this.http.delete<void>(`${this.base}/videos/${id}/`); }
  // voix en éwé et en kabyè
  voices(language: string) { return this.get<Pick<VoicePhrase, 'key' | 'text' | 'audio'>[]>(`voices/${language}/`); }
  voiceUrl(audio: string) { return audio.startsWith('data:') ? audio : `${this.base}/${audio}`; }
  voiceStudio(token: string) { return this.get<{ language: string; phrases: VoicePhrase[] }>(`voices/studio/${token}/`); }
  saveVoice(token: string, body: { key: string; speaker: string; consent: boolean; text?: string; audio?: string }) {
    return this.http.post<VoicePhrase>(`${this.base}/voices/studio/${token}/`, body);
  }
  voiceLink(language: string) { return this.http.post<{ token: string }>(`${this.base}/admin/voices/link/`, { language }); }
  publishVoices(language: string, versions: Record<string, string>) {
    return this.http.post<{ published: number }>(`${this.base}/admin/voices/publish/`, { language, versions });
  }
  /** Don de voix depuis l'assistant (core/voices.py) ; l'identifiant d'envoi rend le rejeu sans doublon. */
  giveVoice(body: { client_id: string; language: string; key: string; text: string; audio: string; duration_ms: number;
    adult: boolean; consent: boolean; training: boolean; recorded_at: string }) {
    return this.http.post<VoiceGift>(`${this.base}/voices/gifts/`, body, { headers: new HttpHeaders({ 'X-Client-Id': body.client_id }) });
  }
  deleteVoiceGift(id: number) { return this.http.delete<void>(`${this.base}/voices/gifts/${id}/`); }
  adminVoiceGifts(language: string) { return this.get<VoiceGift[]>('admin/voice-gifts/', { language }); }
  adminVoiceGift(id: number, action: 'keep' | 'reject' | 'use' | 'delete', audio?: string) {
    return this.http.post<VoiceGift | { key: string } | null>(`${this.base}/admin/voice-gifts/${id}/${action}/`, audio ? { audio } : {});
  }
  deleteVoice(language: string, key: string) { return this.http.post<void>(`${this.base}/admin/voices/delete/`, { language, key }); }
  // « Prêter ma voix » : sans compte, le code secret du navigateur désigne le participant
  private get collector() { return { headers: new HttpHeaders({ 'X-Contributor': localStorage.getItem(COLLECT_KEY) ?? '' }) }; }
  collectJoin(body: { language: CollectLanguage; name: string; adult: boolean; consent: boolean; training: boolean }) {
    return this.http.post<CollectProfile & { secret: string }>(`${this.base}/collect/join/`, body);
  }
  collectMe() { return this.http.get<CollectProfile>(`${this.base}/collect/me/`, this.collector); }
  collectUpdate(body: Partial<Pick<CollectProfile, 'training' | 'language' | 'name'>>) {
    return this.http.patch<CollectProfile>(`${this.base}/collect/me/`, body, this.collector);
  }
  collectForget() { return this.http.delete<void>(`${this.base}/collect/me/`, this.collector); }
  collectRead() { return this.http.get<{ sentence: CollectSentence | null }>(`${this.base}/collect/next/`, { ...this.collector, params: { task: 'read' } }); }
  collectToReview() { return this.http.get<CollectReviewItem>(`${this.base}/collect/next/`, { ...this.collector, params: { task: 'review' } }); }
  collectToWrite() { return this.http.get<{ keys: string[] }>(`${this.base}/collect/next/`, { ...this.collector, params: { task: 'write' } }); }
  collectSentence(body: { text: string; french: string; key: string }) {
    return this.http.post<CollectSentence>(`${this.base}/collect/sentences/`, body, this.collector);
  }
  collectRecording(sentence: number, audio: string) {
    return this.http.post<{ id: number }>(`${this.base}/collect/recordings/`, { sentence, audio }, this.collector);
  }
  collectReview(body: { recording?: number; sentence?: number; agree: boolean }) {
    return this.http.post<void>(`${this.base}/collect/reviews/`, body, this.collector);
  }
  collectStats() { return this.get<CollectStats>('collect/stats/'); }
  adminCollect(language: CollectLanguage) { return this.get<CollectAdmin>('admin/collect/', { language }); }
  adminCollectDelete(type: 'recording' | 'sentence', id: number) { return this.http.post<void>(`${this.base}/admin/collect/delete/`, { type, id }); }
  adminCollectUse(recording: number) { return this.http.post<{ key: string }>(`${this.base}/admin/collect/use/`, { recording }); }
  adminCollectExport(language: CollectLanguage) {
    return this.http.get(`${this.base}/admin/collect/export/`, { params: { language }, responseType: 'blob' });
  }
  validateContent(id: number) { return this.http.post<Content>(`${this.base}/contents/${id}/validate/`, {}); }

  // orientations
  referrals(p: Params = {}) { return this.get<Referral[]>('referrals/', p); }
  createReferral(body: { child_code: string; to_structure_id: number; reason: string }) {
    return this.http.post<Referral>(`${this.base}/referrals/`, body);
  }
  advanceReferral(id: number, action: 'receive' | 'confirm' | 'close') {
    return this.http.post<Referral>(`${this.base}/referrals/${id}/${action}/`, {});
  }

  // centre de santé
  appointments(scope?: 'today') { return this.get<Step[]>('pro/appointments/', { scope }); }
  createAppointment(body: Record<string, unknown>) { return this.http.post<Step>(`${this.base}/pro/appointments/`, body); }
  updateAppointment(id: number, body: Record<string, unknown>) {
    return this.http.patch<Step>(`${this.base}/pro/appointments/${id}/`, body);
  }

  // naissances et état civil (démonstration : pas un acte officiel)
  births() { return this.get<BirthRecord[]>('births/'); }
  declareBirthRecord(body: { child_code: string; birth_date: string; first_name?: string; birth_place?: string; mairie_id?: number | null; other_babies?: string[] }) {
    return this.http.post<BirthRecord>(`${this.base}/births/`, body);
  }
  transmitBirth(id: number, mairie_id: number) { return this.http.post<BirthRecord>(`${this.base}/births/${id}/transmit/`, { mairie_id }); }
  advanceBirth(id: number, step: 'accept' | 'receive' | 'request_info' | 'process' | 'confirm' | 'close', note = '') {
    return this.http.post<BirthRecord>(`${this.base}/births/${id}/advance/${step}/`, { note });
  }
  birthInfoProvided(id: number, note = '') { return this.http.post<BirthRecord>(`${this.base}/births/${id}/provided/`, { note }); }

  // demandes des familles
  requests(p: Params = {}) { return this.get<ServiceRequest[]>('requests/', p); }
  createRequest(body: { kind: RequestKind; to_structure_id: number; category: string; child?: number | null; message?: string; contact?: string }) {
    return this.http.post<ServiceRequest>(`${this.base}/requests/`, body);
  }
  advanceRequest(id: number, step: 'receive' | 'progress' | 'resolve' | 'close', reply = '') {
    return this.http.post<ServiceRequest>(`${this.base}/requests/${id}/advance/${step}/`, { reply });
  }

  // messagerie
  conversations() { return this.get<Conversation[]>('conversations/'); }
  openConversation(body: { structure_id: number; subject: string; body: string; child?: number | null }) {
    return this.http.post<Conversation>(`${this.base}/conversations/`, body);
  }
  messages(id: number) { return this.get<Message[]>(`conversations/${id}/messages/`); }
  sendMessage(id: number, body: string) { return this.http.post<Message>(`${this.base}/conversations/${id}/send/`, { body }); }
  proposeAppointment(id: number, body: { title: string; category: string; date: string; time?: string | null; place?: string; duration?: number | null }) {
    return this.http.post<Step>(`${this.base}/conversations/${id}/propose/`, body);
  }

  // agent communautaire
  tasks() { return this.get<CommunityTask[]>('tasks/'); }
  updateTask(id: number, status: CommunityTask['status']) {
    return this.http.patch<CommunityTask>(`${this.base}/tasks/${id}/`, { status });
  }

  // administration
  users() { return this.get<User[]>('admin/users/'); }
  createProAccount(body: { display_name: string; username: string; role: string; structure_id: number | null }) {
    return this.http.post<User & { temporary_password: string }>(`${this.base}/admin/users/`, body);
  }
  createStructure(body: Partial<Structure>) { return this.http.post<Structure>(`${this.base}/structures/`, body); }
  updateStructure(id: number, body: Partial<Structure>) { return this.http.patch<Structure>(`${this.base}/structures/${id}/`, body); }
  toggleUser(id: number) { return this.http.post<User>(`${this.base}/admin/users/${id}/toggle_active/`, {}); }
  resetUserPassword(id: number) { return this.http.post<User & { temporary_password: string }>(`${this.base}/admin/users/${id}/reset_password/`, {}); }
  accessLogs() { return this.get<AccessLog[]>('admin/access-logs/'); }
  impact() { return this.get<ImpactStats>('admin/impact/'); }

  // droits du parent : export de toutes les données d'un profil
  exportChild(id: number) { return this.get<Record<string, unknown>>(`children/${id}/export/`); }

  // simulation SMS/USSD (*123#) : aucun opérateur connecté
  ussd(input: string) { return this.http.post<UssdReply>(`${this.base}/ussd/simulate/`, { input }); }
}

/** Transforme une erreur DRF en message lisible. */
export function errorMessage(err: unknown): string {
  const e = err as { error?: unknown; status?: number };
  if (e?.status === 0) return 'Serveur injoignable. Vérifiez votre connexion : vos saisies pourront être renvoyées plus tard.';
  const body = e?.error;
  if (typeof body === 'string') return body;
  if (body && typeof body === 'object') {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === 'string') return detail;
    const parts: string[] = [];
    for (const v of Object.values(body as Record<string, unknown>)) {
      if (Array.isArray(v)) parts.push(...v.map(String));
      else if (typeof v === 'string') parts.push(v);
    }
    if (parts.length) return parts.join(' ');
  }
  return 'Une erreur est survenue.';
}
