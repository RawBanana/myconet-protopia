-- Starter projects from the tasks already on the board (Roux approved the layer 21 Dec 2026; the list is in the plan).
-- Run AFTER 20270214900000_protopia_projects_layer.sql. Leads and dates are left empty, to set on each project's page.
--
-- Run it once. It only fills a task that is in no project yet, and changes nothing else about a task: no name, status,
-- circle or person. (After renaming a project, running it again would make the starter one again, empty.)

begin;

create temp table starter (title text, description text, status text) on commit drop;
insert into starter values
  ('Website', 'The public website: how it looks, how people find their way, and the pages still missing.', 'active'),
  ('Social media and content', 'Posting, video, articles and interviews that tell people about Protopia.', 'active'),
  ('Laundry', 'The laundry area and how guests use and pay for it.', 'active'),
  ('The Loft', 'Furnishing the Loft so people want to spend time there.', 'planned'),
  ('Dorms and cleaning', 'Clean, finished dorms and rooms, with clear roles and guidelines.', 'active'),
  ('Water', 'Reliable pressure and hot water everywhere.', 'planned'),
  ('Guest journey', 'From first application to arrival: intake, onboarding and a warm welcome.', 'active'),
  ('Community manager recruitment', 'Finding and setting up a community manager.', 'planned'),
  ('2027 events', 'The 2027 programme and the Incubator Entrepreneur Month.', 'planned'),
  ('Farm', 'Mapping the land, the greenhouse and the turmeric.', 'planned');

insert into public.initiatives (title, description, status, created_by)
select s.title, s.description, s.status, null
  from starter s
 where not exists (select 1 from public.initiatives i where lower(i.title) = lower(s.title));

create temp table starter_link (kind text, id uuid, title text) on commit drop;
insert into starter_link values
  ('task', '7238948a-68d2-405a-88c2-df7edefda30f'::uuid, 'Website'),  -- Digital Nomad landing page
  ('task', '81a2ff4d-7bc1-4b7e-95b6-1ad5ea915e4a'::uuid, 'Website'),  -- Website hero and photography refresh
  ('task', '1db77355-b242-4207-b51b-4fc7f1c43f08'::uuid, 'Website'),  -- Website navigation and conversion
  ('task', 'becf79fb-2cbb-4884-b627-a099890af577'::uuid, 'Website'),  -- Share more about anti-extraction & anti-colonial practices on website
  ('own', 'e5991df5-37fe-4c43-8ae0-e53626994a62'::uuid, 'Website'),  -- Add a "Stay With Us" button to the Wix hero area
  ('task', 'd24ec728-d94b-4a37-b42f-92c600e5a1d7'::uuid, 'Social media and content'),  -- Social video content operations
  ('own', '4dc30ba9-8117-46c2-be1c-37165647928a'::uuid, 'Social media and content'),  -- Finish Postiz setup
  ('own', 'f3aca15c-cbcc-4f4b-88f8-e0806232dfef'::uuid, 'Social media and content'),  -- Write blog articles
  ('own', 'acd5bf5c-7129-4eb5-90d4-de2d032dfd9d'::uuid, 'Social media and content'),  -- Interview Alban for the Wise Crowds
  ('own', '072525c6-9fc6-47c0-b4dd-6f4e8827fb60'::uuid, 'Laundry'),  -- Laundry Protocol: Research mesh bags / buy mesh fabric for
  ('own', '3c5a0854-e245-40d0-b2fa-5f79c39f8773'::uuid, 'Laundry'),  -- Laundry Protocol: Create a payment system w. Roux
  ('own', '700067f9-aed8-4b9c-9157-0ecde3104523'::uuid, 'Laundry'),  -- Paint the curtain for LAUNDRY AIRPORT #junglepunk
  ('own', '0419ea1b-e6dc-4533-95ca-06056ed572b4'::uuid, 'Laundry'),  -- [LAUNDRY AIRPORT] Test a new solution: hang the curtain behind the hammock at th
  ('own', '0b6a88d0-e043-4972-9e3f-c20e3ac033c3'::uuid, 'Laundry'),  -- [LAUNDRY AIRPORT] Go to solution: create cabin + mirror behind the hammock
  ('own', 'd90d2fef-e35a-4bde-8a21-0c26d105002a'::uuid, 'The Loft'),  -- Create cushions for clay sofa & loft (w. foam + green fabric)
  ('own', 'de2619e8-dd3c-4e6a-ab8d-1358b141abe2'::uuid, 'The Loft'),  -- Buy a fan for LOFT
  ('own', '36d8d98c-978f-495f-b9fa-f10fd7156462'::uuid, 'The Loft'),  -- LOFT: get a carpet
  ('own', '75897480-7c5b-4fd8-84d8-cb0401919a87'::uuid, 'The Loft'),  -- LOFT: Buy fabric for Cuddle Puddle
  ('task', 'a9f203ff-ea73-4f7d-bc44-66e22084057e'::uuid, 'Dorms and cleaning'),  -- Cleaning Guidance and Training Materials
  ('task', 'c2ddeaa6-c928-44a0-8319-122e5a0d0f4b'::uuid, 'Dorms and cleaning'),  -- Cleaning Roles, Coverage, and Communication
  ('own', 'fdc52895-d3e6-4652-81db-a22b63b29a59'::uuid, 'Dorms and cleaning'),  -- Guidelines for Dorm & Private Room, Cabins - write, design, print & label
  ('own', '1eb920e4-0b18-4317-8011-d1e6d09c9fe9'::uuid, 'Dorms and cleaning'),  -- Create, Print & Label: Dorm Guidelines x 2
  ('own', '141113e8-612b-40a8-8462-40c04c68c67c'::uuid, 'Dorms and cleaning'),  -- Dorms deep clean
  ('own', '1881d695-5a7c-42e9-933d-4ac17c20555c'::uuid, 'Dorms and cleaning'),  -- Complete the dorm room borders
  ('task', 'c0f8b6b6-56ba-489a-98cd-de9a040cfe31'::uuid, 'Water'),  -- Water-system improvements and testing
  ('own', '6bdffa88-267e-41f1-95ed-5bee3f39eaf2'::uuid, 'Water'),  -- Increase water pressure in the Arthouse bathroom
  ('own', 'a93babb3-8006-4f56-9b3a-887debf41902'::uuid, 'Water'),  -- Sort out Hot Water in the Showers
  ('task', '53aac0ea-0035-4ebd-a892-a0a13f1efcbe'::uuid, 'Guest journey'),  -- Guest Applicant intake and workflow management
  ('task', '7f8123b2-c047-4fa0-9d8e-ab69afbb1208'::uuid, 'Guest journey'),  -- Applicant onboarding
  ('task', '7f9d1f81-ae00-451e-8bad-ab8b72cb89a6'::uuid, 'Guest journey'),  -- Accommodation arrival readiness
  ('own', '8be05f70-e1f0-4694-8669-443a9e1cd587'::uuid, 'Guest journey'),  -- Protopia Goodie Bag at arrival
  ('task', 'f1c9d8b8-cc76-4fa1-ab45-64c10ac97b66'::uuid, 'Community manager recruitment'),  -- Community Manager and Recruitment Setup
  ('task', '7b225e32-f4e4-4997-85f8-b0b19777ba29'::uuid, '2027 events'),  -- Build the 2027 event programme
  ('task', '66075c62-c8f3-47f6-9700-2e0edc55dfe4'::uuid, '2027 events'),  -- Incubator Entrepreneur Month
  ('task', 'ddc914fb-2085-4ff5-8b89-a661d9bdc982'::uuid, 'Farm'),  -- Property planning and site mapping
  ('task', '8918cdfe-ecb6-4c4b-bc20-d63cd2b8399f'::uuid, 'Farm'),  -- permaculture mapping with Roux
  ('task', '93bfa4e3-5e7a-4600-902d-58e768eae22e'::uuid, 'Farm'),  -- Turmeric
  ('task', '414f61ef-a162-4753-b4ac-06d49dfc11ab'::uuid, 'Farm'),  -- green hoouse
  ('own', 'd88b2610-80b1-4067-90b7-6af0b056b588'::uuid, 'Farm')  -- Document the turmeric harvesting process
;

-- Bigger tasks (public.projects), then tasks of their own (public.deliverables)
update public.projects p
   set initiative_id = i.id
  from starter_link l join public.initiatives i on lower(i.title) = lower(l.title)
 where l.kind = 'task' and p.id = l.id and p.initiative_id is null;
update public.deliverables d
   set initiative_id = i.id
  from starter_link l join public.initiatives i on lower(i.title) = lower(l.title)
 where l.kind = 'own' and d.id = l.id and d.initiative_id is null and d.project_id is null;

commit;

-- What each project holds now
select i.title as project, i.status,
       (select count(*) from public.projects p where p.initiative_id = i.id)
     + (select count(*) from public.deliverables d where d.initiative_id = i.id) as tasks
  from public.initiatives i order by i.title;
