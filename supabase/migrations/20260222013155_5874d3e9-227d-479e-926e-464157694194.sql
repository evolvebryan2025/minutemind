
-- Enums
CREATE TYPE public.meeting_status AS ENUM ('uploading', 'transcribing', 'analyzing', 'completed', 'failed');
CREATE TYPE public.action_priority AS ENUM ('low', 'medium', 'high');

-- Profiles table
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email));
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Meetings table
CREATE TABLE public.meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  video_url TEXT,
  video_storage_path TEXT,
  drive_link TEXT,
  duration_seconds INTEGER,
  status meeting_status NOT NULL DEFAULT 'uploading',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own meetings" ON public.meetings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own meetings" ON public.meetings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own meetings" ON public.meetings FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own meetings" ON public.meetings FOR DELETE USING (auth.uid() = user_id);

-- Transcripts table
CREATE TABLE public.transcripts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID REFERENCES public.meetings(id) ON DELETE CASCADE NOT NULL,
  content TEXT NOT NULL,
  speaker_segments JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.transcripts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own transcripts" ON public.transcripts FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = transcripts.meeting_id AND meetings.user_id = auth.uid()));
CREATE POLICY "Users can insert own transcripts" ON public.transcripts FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = transcripts.meeting_id AND meetings.user_id = auth.uid()));

-- Summaries table
CREATE TABLE public.summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID REFERENCES public.meetings(id) ON DELETE CASCADE NOT NULL,
  executive_summary TEXT NOT NULL,
  key_topics JSONB,
  decisions JSONB,
  risks JSONB,
  outcome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.summaries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own summaries" ON public.summaries FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = summaries.meeting_id AND meetings.user_id = auth.uid()));
CREATE POLICY "Users can insert own summaries" ON public.summaries FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = summaries.meeting_id AND meetings.user_id = auth.uid()));

-- Action Items table
CREATE TABLE public.action_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID REFERENCES public.meetings(id) ON DELETE CASCADE NOT NULL,
  description TEXT NOT NULL,
  owner TEXT NOT NULL DEFAULT 'Unassigned',
  deadline TEXT DEFAULT 'No deadline specified',
  priority action_priority NOT NULL DEFAULT 'medium',
  confidence_score NUMERIC(5,2),
  is_completed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.action_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own action items" ON public.action_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = action_items.meeting_id AND meetings.user_id = auth.uid()));
CREATE POLICY "Users can insert own action items" ON public.action_items FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = action_items.meeting_id AND meetings.user_id = auth.uid()));
CREATE POLICY "Users can update own action items" ON public.action_items FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = action_items.meeting_id AND meetings.user_id = auth.uid()));
CREATE POLICY "Users can delete own action items" ON public.action_items FOR DELETE
  USING (EXISTS (SELECT 1 FROM public.meetings WHERE meetings.id = action_items.meeting_id AND meetings.user_id = auth.uid()));

-- Updated_at triggers
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_meetings_updated_at BEFORE UPDATE ON public.meetings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_action_items_updated_at BEFORE UPDATE ON public.action_items FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Storage bucket for videos
INSERT INTO storage.buckets (id, name, public) VALUES ('meeting-videos', 'meeting-videos', false);

CREATE POLICY "Users can upload own videos" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'meeting-videos' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users can view own videos" ON storage.objects FOR SELECT
  USING (bucket_id = 'meeting-videos' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users can delete own videos" ON storage.objects FOR DELETE
  USING (bucket_id = 'meeting-videos' AND auth.uid()::text = (storage.foldername(name))[1]);
