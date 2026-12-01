import React from 'react'
import { Gutter } from '@payloadcms/ui'
import { MEANPACK_SECTIONS, meanpackContentHref, type MeanpackWorkspace } from '../lib/meanpack-workspace'
import type { RecentDoc, UnpublishedDoc } from '../lib/site-activity'

type Props = {
  workspace: MeanpackWorkspace
  tenantName: string
  websiteId?: number | string
  adminRoute?: string
  locale?: string
  recent: RecentDoc[]
  unpublished: UnpublishedDoc[]
  unpublishedTotal: number
  incomplete: boolean
}

export function MeanpackDashboard({ workspace, tenantName, websiteId, adminRoute = '/admin', locale,
  recent, unpublished, unpublishedTotal, incomplete }: Props) {
  return <Gutter>
    <div className="cms-meanpack-dashboard">
      <h2>{tenantName}</h2>
      <div className="publishing-destination">
        <div><strong>Publishing: Live Mean Pack website</strong>
          <p>Publish releases the reviewed language within one minute. Save Draft keeps changes private. Use Publish all languages for completed changes to shared crop or process rows.</p></div>
        <a href={workspace.siteUrl} target="_blank" rel="noreferrer">View live website</a>
        {workspace.previewUrl && <a href={workspace.previewUrl} target="_blank" rel="noreferrer">View preview site</a>}
      </div>
      {incomplete && <p role="alert" className="publishing-error">Website or activity details could not be fully loaded. <a href={adminRoute}>Retry</a></p>}
      <section aria-labelledby="meanpack-business-content">
        <h3 id="meanpack-business-content">Manage the Mean Pack website</h3>
        <p>Keep the existing business information current. Choose a section, select English, Khmer or Chinese, then save a draft and review it in the editor’s preview.</p>
        {websiteId == null ? <p>The website record is not available to this account.</p>
          : <ul className="cms-meanpack-sections">{MEANPACK_SECTIONS.map(section => <li key={section.key}>
            <a href={meanpackContentHref(websiteId, section.key, adminRoute, locale)}>{section.label}</a>
            <p>{section.description}</p>
          </li>)}</ul>}
      </section>
      <div className="cms-meanpack-activity">
        <section><h3>Recent edits</h3>{recent.length ? <ul>{recent.map(doc => <li key={`${doc.collection}-${doc.id}`}>
          <a href={doc.href ?? meanpackContentHref(doc.id, undefined, adminRoute)}>{doc.title}</a><p>{doc.agoText}</p>
        </li>)}</ul> : <p>{incomplete ? 'Recent edits unavailable.' : 'No recent edits.'}</p>}</section>
        <section><h3>Saved drafts{!incomplete && ` (${unpublishedTotal})`}</h3>{unpublished.length ? <ul>{unpublished.map(doc => <li key={`${doc.collection}-${doc.id}`}>
          <a href={doc.href ?? meanpackContentHref(doc.id, undefined, adminRoute)}>{doc.title}</a><p>Draft saved</p>
        </li>)}</ul> : <p>{incomplete ? 'Draft status unavailable.' : 'No saved drafts waiting to publish.'}</p>}</section>
      </div>
      <p className="cms-meanpack-enquiries">Buyer enquiries use the WhatsApp, Telegram and email details in Buyer enquiries &amp; business identity. The website prepares the message for the visitor’s chosen app.</p>
    </div>
  </Gutter>
}
