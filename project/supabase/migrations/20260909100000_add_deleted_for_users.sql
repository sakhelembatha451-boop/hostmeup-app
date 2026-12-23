ALTER TABLE conversations
ADD COLUMN IF NOT EXISTS deleted_for_users uuid[] NOT NULL DEFAULT '{}'::uuid[];

ALTER TABLE messages
ADD COLUMN IF NOT EXISTS deleted_for_users uuid[] NOT NULL DEFAULT '{}'::uuid[];

-- Minimal RLS policy: allow a participant to UPDATE their own entry in deleted_for_users.
DROP POLICY IF EXISTS "messages_update_deleted_for_users" ON messages;
CREATE POLICY "messages_update_deleted_for_users" ON messages FOR UPDATE TO authenticated USING (
  EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = messages.conversation_id
      AND (c.user_id = auth.uid()
           OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin = true))
  )
);
WITH CHECK (
  EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = messages.conversation_id
      AND (c.user_id = auth.uid()
           OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin = true))
  )
);

DROP POLICY IF EXISTS "conversations_update_deleted_for_users" ON conversations;
CREATE POLICY "conversations_update_deleted_for_users" ON conversations FOR UPDATE TO authenticated USING (
  auth.uid() = user_id
  OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin = true)
);
WITH CHECK (
  auth.uid() = user_id
  OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_admin = true)
);
