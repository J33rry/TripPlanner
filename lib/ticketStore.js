import { ID, Permission, Role } from "appwrite";
import { APPWRITE, appwrite } from "./appwrite";
import { fileType } from "./bookings";

// Ticket files live in a private Appwrite bucket. Each file is readable only by
// whoever uploaded it, or by the trip's team once friends have been invited.

const bucketId = APPWRITE.ticketsBucketId;

const permissionsFor = (role) => [Permission.read(role), Permission.update(role), Permission.delete(role)];

function explain(error) {
  if (error?.type === "storage_bucket_not_found") return new Error("Ticket uploads aren’t set up for this Roam yet.");
  if (error?.type === "storage_file_not_found" || error?.code === 404) return new Error("That file is no longer there.");
  if (error?.type === "storage_file_type_unsupported") return new Error("Only PDF, JPG, PNG and WebP files can be attached.");
  return new Error("Couldn’t reach your files. Check your connection and try again.");
}

/** Uploads one file and resolves to { id, name, size }, as a booking keeps it. */
export async function uploadTicket(file, { userId, teamId }) {
  const role = teamId ? Role.team(teamId) : Role.user(userId);
  try {
    const saved = await appwrite().storage.createFile({ bucketId, fileId: ID.unique(), file, permissions: permissionsFor(role) });
    return { id: saved.$id, name: file.name.slice(-200), size: file.size };
  } catch (error) {
    console.error("Couldn’t upload ticket", error);
    throw explain(error);
  }
}

/** Fetches a file with the user's session and resolves to an address this page can open. */
export async function ticketUrl(file) {
  const { client, storage } = appwrite();
  try {
    const data = await client.call("get", new URL(storage.getFileView({ bucketId, fileId: file.id })), {}, {}, "arrayBuffer");
    return URL.createObjectURL(new Blob([data], { type: fileType(file.name) }));
  } catch (error) {
    console.error("Couldn’t open ticket", error);
    throw explain(error);
  }
}

/** Removes files; one that's already gone, or can't be removed, doesn't stop the rest. */
export async function deleteTickets(files) {
  await Promise.all(
    files.map((file) =>
      appwrite().storage.deleteFile({ bucketId, fileId: file.id }).catch((error) => {
        if (error?.code !== 404) console.error("Couldn’t delete ticket", error);
      })
    )
  );
}

/** Gives a trip's files to its team, so everyone on the trip can open them. */
export async function shareTickets(files, teamId) {
  await Promise.all(
    files.map((file) =>
      appwrite().storage.updateFile({ bucketId, fileId: file.id, permissions: permissionsFor(Role.team(teamId)) }).catch((error) => {
        if (error?.code !== 404) throw error;
      })
    )
  );
}
