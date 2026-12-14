/**
 * admin-users: list auth users (GET), confirm an email (POST verify), delete a
 * user (DELETE). Site admins only, except that anyone may delete their own
 * account. Deployed with verify_jwt = false: the caller is checked here, and
 * "admin" is the database's rule (is_admin_or_master(), run as the caller),
 * the same one RLS uses.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { getCaller, isAdmin as callerIsAdmin } from "../_shared/auth.ts";

/** auth.admin.listUsers page size, and a stop so a bad answer can't loop forever. */
const PER_PAGE = 1000;
const MAX_PAGES = 100;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const user = await getCaller(req);
    if (!user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Admin status (GET, POST and non-self DELETE): the database's rule.
    const isAdmin = await callerIsAdmin(user);

    const method = req.method;

    // Non-admins may only self-delete (DELETE their own userId). All other operations require admin.
    if (!isAdmin && method !== "DELETE") {
      return new Response(JSON.stringify({ error: "Not an admin" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (method === "GET") {
      // listUsers() alone returns the first 50 only: page through all of them.
      const users: unknown[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: PER_PAGE });
        if (error) throw error;
        users.push(...data.users);
        // GoTrue says where the next page is (nextPage null on the last one);
        // without that, a short page is the last one.
        const nextPage = (data as { nextPage?: number | null }).nextPage;
        if (data.users.length === 0) break;
        if (nextPage === undefined ? data.users.length < PER_PAGE : !nextPage) break;
      }

      return new Response(JSON.stringify({ users }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (method === "DELETE") {
      const { userId } = await req.json();
      if (!userId) {
        return new Response(JSON.stringify({ error: "Missing userId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Admins may delete any user; non-admins may only self-delete.
      const isSelfDeletion = userId === user.id;
      if (!isAdmin && !isSelfDeletion) {
        return new Response(JSON.stringify({ error: "Not authorized to delete this user" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (error) throw error;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (method === "POST") {
      const { action, userId } = await req.json();
      if (!userId) {
        return new Response(JSON.stringify({ error: "Missing userId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (action === "verify") {
        const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { email_confirm: true });
        if (error) throw error;
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ error: "Invalid action" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error)?.message ?? String(error) }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
