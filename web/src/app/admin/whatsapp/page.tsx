import { redirect } from 'next/navigation'

/** Admin › WhatsApp is now Admin › Inbox (Roux, 21 Dec 2026); old links and bookmarks land there */
export default function AdminWhatsAppPage() {
  redirect('/admin/inbox')
}
