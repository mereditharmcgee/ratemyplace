import type { APIContext } from 'astro';
import { getDB } from '../../../../lib/db';
import { createAuditLog } from '../../../../lib/audit';
import { getClientIP } from '../../../../lib/rateLimit';
import { getEnv } from '../../../../lib/runtime';
import { removeVerificationFiles, verificationKeysForBuilding } from '../../../../lib/verificationFiles';

export async function PATCH(context: APIContext): Promise<Response> {
  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Require admin
  if (!context.locals.user.isAdmin) {
    return new Response(JSON.stringify({ error: 'Admin access required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const buildingId = context.params.id;
  if (!buildingId) {
    return new Response(JSON.stringify({ error: 'Building ID required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const body = await context.request.json();
    const {
      address,
      neighborhood,
      city,
      state,
      zip_code,
      year_built,
      unit_count,
      building_type,
      landlord_id,
      property_manager_id,
      admin_notes,
      owner_name,
      owner_entity,
      owner_website,
    } = body;

    const db = getDB(context);

    // Check if building exists
    // The link columns come along for the audit row's old value (privacy round 1, piece 5).
    const building = await db
      .prepare('SELECT id, landlord_id, property_manager_id FROM buildings WHERE id = ?')
      .bind(buildingId)
      .first<{ id: string; landlord_id: string | null; property_manager_id: string | null }>();
    if (!building) {
      return new Response(JSON.stringify({ error: 'Building not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Build update query dynamically
    const updates: string[] = [];
    const values: any[] = [];

    if (address !== undefined) {
      updates.push('address = ?');
      values.push(address);
    }
    if (neighborhood !== undefined) {
      updates.push('neighborhood = ?');
      values.push(neighborhood || null);
    }
    if (city !== undefined) {
      updates.push('city = ?');
      values.push(city || null);
    }
    if (state !== undefined) {
      updates.push('state = ?');
      values.push(state || null);
    }
    if (zip_code !== undefined) {
      updates.push('zip_code = ?');
      values.push(zip_code || null);
    }
    if (year_built !== undefined) {
      updates.push('year_built = ?');
      values.push(year_built || null);
    }
    if (unit_count !== undefined) {
      updates.push('unit_count = ?');
      values.push(unit_count || null);
    }
    if (building_type !== undefined) {
      updates.push('building_type = ?');
      values.push(building_type || null);
    }
    if (landlord_id !== undefined) {
      updates.push('landlord_id = ?');
      values.push(landlord_id || null);
    }
    if (property_manager_id !== undefined) {
      updates.push('property_manager_id = ?');
      values.push(property_manager_id || null);
    }
    if (admin_notes !== undefined) {
      updates.push('admin_notes = ?');
      values.push(admin_notes || null);
    }
    if (owner_name !== undefined) {
      updates.push('owner_name = ?');
      values.push(owner_name || null);
    }
    if (owner_entity !== undefined) {
      updates.push('owner_entity = ?');
      values.push(owner_entity || null);
    }
    if (owner_website !== undefined) {
      updates.push('owner_website = ?');
      values.push(owner_website || null);
    }

    if (updates.length === 0) {
      return new Response(JSON.stringify({ error: 'No fields to update' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    updates.push('updated_at = unixepoch()');
    values.push(buildingId);

    await db.prepare(`
      UPDATE buildings
      SET ${updates.join(', ')}
      WHERE id = ?
    `).bind(...values).run();

    // Audit log — records which fields an admin changed (owner data, landlord
    // link, internal notes) without echoing the full old row. A landlord or property-manager
    // link change also records the old and new id, so the log shows what a correction replaced.
    const linkOld: Record<string, string | null> = {};
    const linkNew: Record<string, string | null> = {};
    if (landlord_id !== undefined && (landlord_id || null) !== building.landlord_id) {
      linkOld.landlord_id = building.landlord_id;
      linkNew.landlord_id = landlord_id || null;
    }
    if (property_manager_id !== undefined && (property_manager_id || null) !== building.property_manager_id) {
      linkOld.property_manager_id = building.property_manager_id;
      linkNew.property_manager_id = property_manager_id || null;
    }
    await createAuditLog(db, {
      adminUserId: context.locals.user.id,
      adminIp: getClientIP(context),
      actionType: 'building_updated',
      entityType: 'building',
      entityId: buildingId,
      ...(Object.keys(linkOld).length > 0 ? { oldValue: linkOld } : {}),
      newValue: { fields: updates.filter((u) => !u.startsWith('updated_at')), ...linkNew },
    });

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error updating building:', error);
    return new Response(JSON.stringify({ error: 'Failed to update building' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

export async function DELETE(context: APIContext): Promise<Response> {
  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Require admin
  if (!context.locals.user.isAdmin) {
    return new Response(JSON.stringify({ error: 'Admin access required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const buildingId = context.params.id;
  if (!buildingId) {
    return new Response(JSON.stringify({ error: 'Building ID required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    // Check if building exists
    const building = await db.prepare('SELECT id, address FROM buildings WHERE id = ?').bind(buildingId).first<{ id: string; address: string }>();
    if (!building) {
      return new Response(JSON.stringify({ error: 'Building not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Check if building has reviews - warn but still allow deletion
    const reviewCount = await db.prepare('SELECT COUNT(*) as count FROM reviews WHERE building_id = ?').bind(buildingId).first<{ count: number }>();

    // Remove the proof-of-address files of the building's reviews first: the delete below
    // cascades to the reviews and their verification_images rows. A failed file delete is
    // logged and counted, and the building is still deleted.
    const verificationFiles = await removeVerificationFiles(
      getEnv(context).VERIFICATION_BUCKET,
      await verificationKeysForBuilding(db, buildingId),
      '/api/admin/buildings/[id]',
    );

    // Delete building (cascades to reviews due to ON DELETE CASCADE)
    await db.prepare('DELETE FROM buildings WHERE id = ?').bind(buildingId).run();

    // Audit log — this can silently destroy tenant reviews via the cascade, so
    // record what was deleted and how many reviews and files went with it.
    await createAuditLog(db, {
      adminUserId: context.locals.user.id,
      adminIp: getClientIP(context),
      actionType: 'building_deleted',
      entityType: 'building',
      entityId: buildingId,
      oldValue: { address: building.address, reviewsDeleted: reviewCount?.count || 0 },
      newValue: { verificationFiles },
    });

    return new Response(JSON.stringify({
      success: true,
      deleted: building.address,
      reviewsDeleted: reviewCount?.count || 0
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error deleting building:', error);
    return new Response(JSON.stringify({ error: 'Failed to delete building' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

export async function GET(context: APIContext): Promise<Response> {
  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Require admin
  if (!context.locals.user.isAdmin) {
    return new Response(JSON.stringify({ error: 'Admin access required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const buildingId = context.params.id;
  if (!buildingId) {
    return new Response(JSON.stringify({ error: 'Building ID required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    const building = await db.prepare(`
      SELECT
        b.*,
        l.name as landlord_name,
        pm.name as property_manager_name
      FROM buildings b
      LEFT JOIN landlords l ON b.landlord_id = l.id
      LEFT JOIN property_managers pm ON b.property_manager_id = pm.id
      WHERE b.id = ?
    `).bind(buildingId).first();

    if (!building) {
      return new Response(JSON.stringify({ error: 'Building not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Get reviews for this building
    const reviews = await db.prepare(`
      SELECT
        r.id,
        r.review_title,
        r.status,
        r.overall_score,
        r.created_at,
        u.email as user_email
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      WHERE r.building_id = ?
      ORDER BY r.created_at DESC
    `).bind(buildingId).all();

    return new Response(JSON.stringify({
      building,
      reviews: reviews.results
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error fetching building:', error);
    return new Response(JSON.stringify({ error: 'Failed to fetch building' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
