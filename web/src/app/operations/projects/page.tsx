import { redirect } from 'next/navigation'

/** The projects are a tab of Operations; this address leads there */
export default function ProjectsPage() {
  redirect('/operations?tab=projects')
}
