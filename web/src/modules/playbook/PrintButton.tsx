'use client'

import { Button } from '@/core/components/v4'

/** The browser's own print window, which also saves as a PDF. Only what is marked pb-print goes on the paper (playbook.css) */
export function PrintButton({ label = 'Print or save as PDF' }: { label?: string }) {
  return <span data-no-app><Button icon="file" variant="secondary" onClick={() => window.print()}>{label}</Button></span>
}
