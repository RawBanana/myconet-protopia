import Link from 'next/link'
import { createClient } from '@/core/lib/supabase/server'
import { EmptyState, PageHeader } from '@/core/components/v4'
import MarketingView from './MarketingView'
import { POST_SELECT, type Post } from './postiz'
import { postizOn } from './postiz-server'
import { ASSET_SELECT, FOLDER_SELECT, isMarketingTeam, type Asset, type Folder } from './assets'

/**
 * Marketing assets (Roux, 29 Dec 2026): what we post and print, in folders, with its words and where it was posted.
 * The whole list comes at once (names and words, no files), so opening a folder is instant; pictures load as they show.
 */
export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ folder?: string; asset?: string }> }) {
  const sp = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return (
      <div className="v4-page">
        <PageHeader title="Marketing assets" />
        <p className="v4-hint"><Link href={`/auth/login?next=${encodeURIComponent(sp.asset ? `/marketing?asset=${sp.asset}` : '/marketing')}`}>Sign in</Link> to see them.</p>
      </div>
    )
  }
  const [me, mayAdd, folders, assets, posts] = await Promise.all([
    supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle(),
    // The same question the database asks for finds: is this person part of the community yet?
    supabase.rpc('can_add_finds'),
    supabase.from('marketing_folders').select(FOLDER_SELECT).order('name').limit(500),
    supabase.from('marketing_assets').select(ASSET_SELECT).order('name').limit(1000),
    supabase.from('marketing_posts').select(POST_SELECT).neq('state', 'cancelled').order('post_at', { ascending: false }).limit(1000),
  ])
  if (folders.error || assets.error || mayAdd.data !== true) {
    return (
      <div className="v4-page">
        <PageHeader title="Marketing assets" />
        <EmptyState icon="image" title={mayAdd.data === true ? 'Not ready yet' : 'For the community'} text={mayAdd.data === true ? 'Try again in a few minutes.' : 'It opens once you have a stay, a role or a task here.'} />
      </div>
    )
  }
  return (
    <MarketingView
      folders={folders.data as Folder[]}
      assets={assets.data as unknown as Asset[]}
      posts={(posts.data ?? []) as Post[]}
      postiz={postizOn()}
      team={isMarketingTeam(me.data?.role ?? 'explorer')}
      userId={user.id}
      openFolder={sp.folder ?? null}
      openAsset={sp.asset ?? null}
    />
  )
}
