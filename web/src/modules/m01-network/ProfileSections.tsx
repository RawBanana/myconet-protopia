'use client'
import { Button } from '@/core/components/ui/button'
import { Input } from '@/core/components/ui/input'
import { Textarea } from '@/core/components/ui/textarea'
import { Label } from '@/core/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select'
import { profileMissing } from '@/modules/m01-network/lib/profile-missing'
import { Icon as V4Icon } from '@/core/components/v4'
import { Loader2, Plus, Camera } from '@/core/components/v4/lucide-compat'
import { PillPicker } from '@/core/components/v4/PillPicker'
import { HomePicker } from '@/core/components/v4/HomePicker'
import { homesOf, homesToFields } from '@/core/lib/homes'
import { DESCRIBES, pastel, valueList, type PillStats } from '@/core/lib/skills-interests'
import { type FormProps, COMPENSATION, EYES, type FormData, GROWTH_VISIBILITY, HUMAN_DESIGN, MBTI_TYPES, OFFER_CATEGORIES, REQUEST_CATEGORIES, ZODIAC } from './lib/profile-form'
import { Field, ItemCard, OceanSlider, ValueChips } from './ProfileFormParts'
import { RealNameFields } from './RealNameFields'
import OwnBirthday from '@/modules/birthdays/OwnBirthday'

// Edit profile's sections, one component each (ProfileWizard shows the one for the tab you're on)

/** Achievement banner, once the whole profile is filled in */
export function AchievementBanner() {
  return (
    <div style={{
      marginBottom: 24, padding: '14px 18px', borderRadius: 12,
      background: 'linear-gradient(135deg, color-mix(in srgb, var(--m1) 18%, transparent), color-mix(in srgb, var(--accent-color) 12%, transparent))',
      border: '1px solid color-mix(in srgb, var(--m1) 35%, var(--rule))',
      display: 'flex', alignItems: 'center', gap: 14,
    }}>
      <div style={{
        width: 44, height: 44, borderRadius: '50%', flexShrink: 0,
        background: 'linear-gradient(135deg, var(--m1), var(--accent-color))',
        display: 'grid', placeItems: 'center',
        color: '#fff', boxShadow: '0 2px 8px color-mix(in srgb, var(--m1) 35%, transparent)',
      }}><V4Icon name="spark" size={22} /></div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)', marginBottom: 2 }}>
          Achievement unlocked — Profile Pioneer
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
          You completed your full member profile. Badge added to your Achievements.
        </div>
      </div>
      <a href="/achievements" style={{
        fontSize: 12, fontWeight: 600, color: 'var(--m1)',
        textDecoration: 'none', whiteSpace: 'nowrap',
        padding: '6px 12px', borderRadius: 8,
        border: '1px solid color-mix(in srgb, var(--m1) 30%, var(--rule))',
      }}>View badge →</a>
    </div>
  )
}

/** How complete the profile is, and what's still to add (each a link to its field) */
export function CompletionMeter({ done, showAll, onShowAll, onJump }: { done: ReturnType<typeof profileMissing>; showAll: boolean; onShowAll: () => void; onJump: (key: string) => void }) {
  return (
    <section className={`pe4-meter${done.missing.length ? '' : ' pe4-meter--done'}`} aria-label="How complete your profile is">
      <div className="pe4-meter__top">Your profile<span>{done.pct}%</span></div>
      <div className="pe4-meter__bar" role="progressbar" aria-valuenow={done.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done.pct}%` }} /></div>
      <p className="pe4-meter__todo">
        {done.missing.length
          ? (() => {
              // On a phone a long list is a wall of links: the first four, then "and N more" (#108)
              const shown = showAll || done.missing.length <= 5 ? done.missing : done.missing.slice(0, 4)
              const more = done.missing.length - shown.length
              return <>Still to add: {shown.map((c, i) => (
                <span key={c.key}>{i > 0 && (!more && i === shown.length - 1 ? ' and ' : ', ')}<button type="button" onClick={() => onJump(c.key)}>{c.label}</button></span>
              ))}{more > 0 && <> and <button type="button" className="pe4-meter__more" onClick={onShowAll}>{more} more</button></>}</>
            })()
          : 'Your profile is complete'}
      </p>
    </section>
  )
}

/** About: photo, name, headline, a few sentences */
export function AboutFields({ form, update, avatarUrl, avatarUploading, onAvatarPick }: FormProps & { avatarUrl: string | null; avatarUploading: boolean; onAvatarPick: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <>
      {/* Avatar upload */}
      <div className="flex flex-col items-center gap-2 pb-2">
        <label htmlFor="avatar-upload" id="pe-photo" className="cursor-pointer group relative pe4-photo">
          <div className="pe4-photo__img" style={{ width: 88, height: 88, borderRadius: '50%', overflow: 'hidden', background: 'var(--accent-soft)', border: '2px solid var(--rule)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, fontWeight: 700, color: 'var(--accent)', position: 'relative' }}>
            {avatarUrl
              ? <img src={avatarUrl} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <span>{(form.first_name?.[0] ?? '?').toUpperCase()}</span>
            }
            <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0, transition: 'opacity 150ms' }}
              className="group-hover:opacity-100">
              {avatarUploading
                ? <Loader2 style={{ width: 22, height: 22, color: '#fff' }} className="animate-spin" />
                : <Camera style={{ width: 22, height: 22, color: '#fff' }} />
              }
            </div>
          </div>
          <span className="pe4-photo__badge" aria-hidden><V4Icon name="camera" size={16} /></span>
        </label>
        <input id="avatar-upload" type="file" accept="image/*" className="hidden" onChange={onAvatarPick} aria-label={avatarUrl ? 'Change photo' : 'Add a photo'} />
        <span className="pe4-photo__hint" style={{ fontSize: 12, color: 'var(--ink-4)' }}>Click photo to change</span>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name people see" hint="What everyone here calls you: a nickname is fine">
          <Input id="pe-name" value={form.first_name} onChange={e => update('first_name', e.target.value)} placeholder="e.g. Alex" />
        </Field>
        <Field label="Last name">
          <Input value={form.last_name} onChange={e => update('last_name', e.target.value)} placeholder="e.g. Rivera" />
        </Field>
      </div>
      <RealNameFields />
      <OwnBirthday />
      <Field label="Headline" hint="A few words under your name">
        <Input id="pe-headline" value={form.headline} onChange={e => update('headline', e.target.value)}
          placeholder="e.g. Permaculture designer and community builder" />
      </Field>
      <Field label="What are you up to in this world?"
        hint={EYES ? 'A few sentences about you, your work and what brings you here' : 'Public: anyone can see your name, headline, this and your links. The rest of your profile is only for people who have signed up.'}>
        <Textarea value={form.public_bio} onChange={e => update('public_bio', e.target.value)} rows={4} maxLength={1000}
          placeholder={EYES ? 'e.g. I grow food and teach composting. I’m here to learn how a community runs.' : 'A few sentences about you, your work and what brings you here'} />
      </Field>
    </>
  )
}

/** Links: website and social; `children` goes under them (Keep me posted, with hosting questions) */
export function LinksFields({ form, update, children }: FormProps & { children?: React.ReactNode }) {
  return (
    <>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Website">
          <Input value={form.website_url} onChange={e => update('website_url', e.target.value)} placeholder="yoursite.com" inputMode="url" />
        </Field>
        <Field label="Instagram">
          <Input value={form.instagram} onChange={e => update('instagram', e.target.value)} placeholder="@yourname" />
        </Field>
        <Field label="LinkedIn">
          <Input value={form.linkedin} onChange={e => update('linkedin', e.target.value)} placeholder="yourname or profile link" />
        </Field>
        <Field label="X / Twitter">
          <Input value={form.twitter} onChange={e => update('twitter', e.target.value)} placeholder="@yourname" />
        </Field>
      </div>
      {children}
    </>
  )
}

/** Where you live (one or more homes) */
export function PlaceField({ form, onPlace }: { form: FormData; onPlace: (city: string, country: string) => void }) {
  return (
    <div id="pe-city">
      <HomePicker value={homesOf(form.city, form.country)} onChange={h => { const f = homesToFields(h); onPlace(f.city ?? '', f.country ?? '') }} />
    </div>
  )
}

/** What best describes you (kinds of people) */
export function TypesField({ form, update }: FormProps) {
  return (
    <div className="space-y-3" id="pe-types">
      <Label className="pe4-field__label">What best describes you?</Label>
      <div className="pp-describes">
        {[...DESCRIBES, ...form.user_types.filter(t => t !== 'Community Member' && !DESCRIBES.some(d => d.id === t)).map(t => ({ id: t, label: t, hint: 'Picked earlier' }))].map((d, i) => (
          <button key={d.id} type="button" style={pastel(i) as React.CSSProperties} className="pp-pill" aria-pressed={form.user_types.includes(d.id)} title={d.hint}
            onClick={() => update('user_types', form.user_types.includes(d.id) ? form.user_types.filter(x => x !== d.id) : [...form.user_types, d.id])}>
            {form.user_types.includes(d.id) && <V4Icon name="check" size={16} />}{d.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Skills and interests, as pills */
export function SkillsFields({ form, update, stats, shared, onShared }: FormProps & { stats: PillStats; shared: string[]; onShared: (v: string[]) => void }) {
  return (
    <div className="grid gap-8" id="pe-skills">
      <PillPicker label="What are the areas you have experience with?" hint="Pick from the groups, then tap the ones you’re excited to share: they show under Offers."
        value={form.skills} onChange={v => update('skills', v)} stats={stats} share={{ value: shared, onChange: onShared }} />
      <PillPicker label="What are you curious about?" hint="The same groups. Pick what you’d love to learn or explore."
        value={form.interests} onChange={v => update('interests', v)} stats={stats} ownExample="Mushrooms" />
    </div>
  )
}

/** Values (as names, one chip each) and what you're creating */
export function ValuesFields({ form, update }: FormProps) {
  const list = valueList(form.values_principles)
  return (
    <>
      <Field id="pe-values" label="Your values" hint="A word or two each, the way the community names its values. Just values; your days and habits have their own place.">
        {list || !form.values_principles.trim()
          ? <ValueChips value={list ?? []} onChange={v => update('values_principles', v.join('\n'))} />
          : <>
              <Textarea value={form.values_principles} onChange={e => update('values_principles', e.target.value)} className="min-h-[120px]" />
              <p className="text-xs text-muted-foreground pe4-field__hint">You wrote these as text. Put each value on its own line, a word or two each, and they show as names.</p>
            </>}
      </Field>
      <Field label="What are you creating?">
        <Textarea value={form.what_creating} onChange={e => update('what_creating', e.target.value)}
          placeholder="The projects, visions or initiatives you’re working on"
          className="min-h-[100px]" />
      </Field>
    </>
  )
}

/** Personality: Myers-Briggs and the Big Five */
export function PersonalityFields({ form, update }: FormProps) {
  return (
    <>
      <Field label="Myers-Briggs type" hint={<>
          Don’t know your type? Find out with the free test at{' '}
          <a href="https://www.16personalities.com/" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
            16personalities.com
          </a>
          {' '}(about 10 minutes), then pick it here.
        </>}>
        <Select value={form.myersBriggs} onValueChange={v => update('myersBriggs', v)}>
          <SelectTrigger><SelectValue placeholder="Select your type" /></SelectTrigger>
          <SelectContent>
            {MBTI_TYPES.map(t => (
              <SelectItem key={t.code} value={t.code}>{t.code} – {t.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Big Five (OCEAN)" hint={<>
          Not sure where you sit? Take the free Big Five test at{' '}
          <a href="https://bigfivepersonality.me/" target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
            bigfivepersonality.me
          </a>
          , then set each slider to match your results.
        </>}>
        <div className="pe4-ocean">
        <OceanSlider label="Openness" value={form.ocean.openness}
          onChange={v => update('ocean', { ...form.ocean, openness: v })}
          description="Curiosity, creativity, and openness to new experiences"
          low="Conventional" high="Curious & creative" />
        <OceanSlider label="Conscientiousness" value={form.ocean.conscientiousness}
          onChange={v => update('ocean', { ...form.ocean, conscientiousness: v })}
          description="Organization, dependability, and self-discipline"
          low="Spontaneous" high="Organised & disciplined" />
        <OceanSlider label="Extraversion" value={form.ocean.extraversion}
          onChange={v => update('ocean', { ...form.ocean, extraversion: v })}
          description="Sociability, energy, and talkativeness"
          low="Introvert" high="Extravert" />
        <OceanSlider label="Agreeableness" value={form.ocean.agreeableness}
          onChange={v => update('ocean', { ...form.ocean, agreeableness: v })}
          description="Cooperation, trust, and helpfulness"
          low="Direct & independent" high="Harmony-seeking" />
        <OceanSlider label="Neuroticism" value={form.ocean.neuroticism}
          onChange={v => update('ocean', { ...form.ocean, neuroticism: v })}
          description="Emotional sensitivity and tendency to experience negative emotions"
          low="Calm & stable" high="Emotionally intense" />
        </div>
      </Field>
    </>
  )
}

/** Signs: sun, moon, rising, Human Design, Gene Key, Mayan */
export function SignsFields({ form, update }: FormProps) {
  return (
    <>
      <div className="pe4-subhead"><h3 className="pe4-sub">Signs</h3><p className="pe4-field__hint">All optional. Share the ones you know.</p></div>
      <div className="grid sm:grid-cols-3 gap-4">
        {[
          { label: 'Sun sign',    val: form.astrologySun,    key: 'astrologySun' },
          { label: 'Moon sign',   val: form.astrologyMoon,   key: 'astrologyMoon' },
          { label: 'Rising sign', val: form.astrologyRising, key: 'astrologyRising' },
        ].map(({ label, val, key }) => (
          <Field key={key} label={label}>
            <Select value={val} onValueChange={v => update(key as keyof FormData, v as any)}>
              <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>{ZODIAC.map(z => <SelectItem key={z} value={z}>{z}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        ))}
      </div>
      <div className="grid sm:grid-cols-3 gap-4">
      <Field label="Human Design type">
        <Select value={form.humanDesign} onValueChange={v => update('humanDesign', v)}>
          <SelectTrigger><SelectValue placeholder="Select your type" /></SelectTrigger>
          <SelectContent>{HUMAN_DESIGN.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Gene Key / I Ching">
        <Input value={form.geneKey} onChange={e => update('geneKey', e.target.value)} placeholder="e.g. Gene Key 22" />
      </Field>
      <Field label="Mayan sign">
        <Input value={form.mayan} onChange={e => update('mayan', e.target.value)} placeholder="e.g. White Rhythmic Wizard" />
      </Field>
      </div>
    </>
  )
}

/** Growth: goals, fears, healing; without the eyes, who sees fears and healing */
export function GrowthFields({ form, update }: FormProps) {
  return (
    <>
      <Field label="Goals and aspirations" hint="What you’re working towards, what you’d love to create in the next few years">
        <Textarea id="pe-goals" value={form.goals} onChange={e => update('goals', e.target.value)}
          placeholder="e.g. Start a seed library and learn natural building"
          className="min-h-[120px]" />
      </Field>
      <Field label="Fears and challenges" hint="Optional. Sharing what’s hard helps people meet you where you are.">
        <Textarea value={form.fears} onChange={e => update('fears', e.target.value)}
          placeholder="What you’re working to overcome"
          className="min-h-[100px]" />
      </Field>
      <Field label="Healing journey" hint="Optional. Share only what feels comfortable.">
        <Textarea value={form.traumas} onChange={e => update('traumas', e.target.value)}
          placeholder="The healing work you’re doing, what you’ve come through"
          className="min-h-[100px]" />
      </Field>
      {!EYES && <div className="space-y-2" id="pe-growth">
        <Label>Who can see your fears and healing journey?</Label>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Who can see your fears and healing journey">
          {GROWTH_VISIBILITY.map(o => {
            const on = form.growthVisibility === o.id
            return (
              <label key={o.id} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors pe4-choice${on ? ' pe4-choice--on' : ''} ${on ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'}`}>
                <input type="radio" name="growth-visibility" checked={on} onChange={() => update('growthVisibility', o.id)} className="mt-1" />
                <span>
                  <span className={`block text-sm font-medium ${on ? 'text-primary' : ''}`}>{o.label}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">{o.description}</span>
                </span>
              </label>
            )
          })}
        </div>
      </div>}
    </>
  )
}

/** Offers: what you can share */
export function OffersFields({ form, update }: FormProps) {
  return (
    <>
      <div className="pe4-subhead"><h3 className="pe4-sub">What can you offer?</h3><p className="pe4-field__hint">Services, skills or things you can share with the community</p></div>
      <div className="space-y-4" id="pe-offer">
        {form.offers.map((offer, i) => (
          <ItemCard key={i} title={`Offer ${i + 1}`} removeLabel="Remove this offer"
            onRemove={() => update('offers', form.offers.filter((_, j) => j !== i))}>
              <Field label="Title">
                <Input value={offer.title} onChange={e => {
                  const o = [...form.offers]; o[i] = { ...o[i], title: e.target.value }; update('offers', o)
                }} placeholder="e.g. Permaculture design consultation" />
              </Field>
              <Field label="Description">
                <Textarea value={offer.description} onChange={e => {
                  const o = [...form.offers]; o[i] = { ...o[i], description: e.target.value }; update('offers', o)
                }} placeholder="What it is, how it works" />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Category">
                  <Select value={offer.category} onValueChange={v => {
                    const o = [...form.offers]; o[i] = { ...o[i], category: v }; update('offers', o)
                  }}>
                    <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                    <SelectContent>{OFFER_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Compensation">
                  <Select value={offer.compensation_model} onValueChange={v => {
                    const o = [...form.offers]; o[i] = { ...o[i], compensation_model: v }; update('offers', o)
                  }}>
                    <SelectTrigger><SelectValue placeholder="Select model" /></SelectTrigger>
                    <SelectContent>{COMPENSATION.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              </div>
              {(offer.compensation_model === 'Fixed Price' || offer.compensation_model === 'Hourly') && (
                <Field label="Price">
                  <Input value={offer.price} onChange={e => {
                    const o = [...form.offers]; o[i] = { ...o[i], price: e.target.value }; update('offers', o)
                  }} placeholder="e.g. $50 an hour" />
                </Field>
              )}
          </ItemCard>
        ))}
      </div>
      <Button variant="outline" className="w-full pe4-add"
        onClick={() => update('offers', [...form.offers, { title: '', description: '', category: '', compensation_model: 'Other', price: '' }])}>
        <Plus className="mr-2 h-4 w-4" />Add offer
      </Button>
    </>
  )
}

/** Requests: what you're looking for */
export function RequestsFields({ form, update }: FormProps) {
  return (
    <>
      <div className="pe4-subhead"><h3 className="pe4-sub">What are you looking for?</h3><p className="pe4-field__hint">Help, things or connections you need</p></div>
      <div className="space-y-4" id="pe-request">
        {form.requests.map((req, i) => (
          <ItemCard key={i} title={`Request ${i + 1}`} removeLabel="Remove this request"
            onRemove={() => update('requests', form.requests.filter((_, j) => j !== i))}>
              <Field label="What do you need?">
                <Textarea value={req.request_text} onChange={e => {
                  const r = [...form.requests]; r[i] = { ...r[i], request_text: e.target.value }; update('requests', r)
                }} placeholder="What you’re looking for" />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Category">
                  <Select value={req.category} onValueChange={v => {
                    const r = [...form.requests]; r[i] = { ...r[i], category: v }; update('requests', r)
                  }}>
                    <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                    <SelectContent>{REQUEST_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Urgency">
                  <Select value={req.urgency} onValueChange={v => {
                    const r = [...form.requests]; r[i] = { ...r[i], urgency: v }; update('requests', r)
                  }}>
                    <SelectTrigger><SelectValue placeholder="Select urgency" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="low">Low – Whenever</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="high">High – Soon</SelectItem>
                      <SelectItem value="urgent">Urgent – ASAP</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
          </ItemCard>
        ))}
      </div>
      <Button variant="outline" className="w-full pe4-add"
        onClick={() => update('requests', [...form.requests, { request_text: '', category: '', urgency: 'normal' }])}>
        <Plus className="mr-2 h-4 w-4" />Add request
      </Button>
    </>
  )
}

/** Travel plans */
export function TravelFields({ form, update }: FormProps) {
  return (
    <>
      <div className="pe4-subhead"><h3 className="pe4-sub">Where are you heading?</h3><p className="pe4-field__hint">Places you plan to travel to, so people can connect you with communities on the way</p></div>
      <div className="space-y-4" id="pe-travel">
        {form.placesTraveling.map((plan, i) => (
          <ItemCard key={i} title={`Travel plan ${i + 1}`} removeLabel="Remove this travel plan"
            onRemove={() => update('placesTraveling', form.placesTraveling.filter((_, j) => j !== i))}>
              <Field label="Destination">
                <Input value={plan.location} onChange={e => {
                  const t = [...form.placesTraveling]; t[i] = { ...t[i], location: e.target.value }; update('placesTraveling', t)
                }} placeholder="e.g. Costa Rica" />
              </Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="From">
                  <Input type="date" value={plan.startDate} onChange={e => {
                    const t = [...form.placesTraveling]; t[i] = { ...t[i], startDate: e.target.value }; update('placesTraveling', t)
                  }} />
                </Field>
                <Field label="Until">
                  <Input type="date" value={plan.endDate} onChange={e => {
                    const t = [...form.placesTraveling]; t[i] = { ...t[i], endDate: e.target.value }; update('placesTraveling', t)
                  }} />
                </Field>
              </div>
              <Field label="Notes">
                <Textarea value={plan.notes} onChange={e => {
                  const t = [...form.placesTraveling]; t[i] = { ...t[i], notes: e.target.value }; update('placesTraveling', t)
                }} placeholder="What are you looking to do there?" />
              </Field>
          </ItemCard>
        ))}
      </div>
      <Button variant="outline" className="w-full pe4-add"
        onClick={() => update('placesTraveling', [...form.placesTraveling, { location: '', startDate: '', endDate: '', notes: '' }])}>
        <Plus className="mr-2 h-4 w-4" />Add travel plan
      </Button>
    </>
  )
}
