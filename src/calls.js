import { Constants } from "@lng2004/discord.js-selfbot-v13";

const PRIVATE_TYPES = new Set(["DM", "GROUP_DM"]);
const GUILD_VOICE_TYPES = new Set(["GUILD_VOICE", "GUILD_STAGE_VOICE"]);
const SYNC_TIMEOUT_MS = 1_500;
const SYNC_STEP_MS = 150;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export function isPrivateCall(channel) {
  return PRIVATE_TYPES.has(channel?.type);
}

export function isJoinable(channel) {
  return isPrivateCall(channel) || GUILD_VOICE_TYPES.has(channel?.type);
}

export function requestCallState(client, channel) {
  client.ws?.broadcast?.({ op: Constants.Opcodes.DM_UPDATE, d: { channel_id: channel.id } });
}

export async function callUsers(client, channel) {
  let users = channel.voiceUsers;
  if (users.size > 0) {
    return users;
  }
  requestCallState(client, channel);
  for (let waited = 0; waited < SYNC_TIMEOUT_MS; waited += SYNC_STEP_MS) {
    await delay(SYNC_STEP_MS);
    users = channel.voiceUsers;
    if (users.size > 0) {
      return users;
    }
  }
  return users;
}

export function othersInVoice(client, channel) {
  if (!channel) {
    return null;
  }
  const selfId = client.user?.id;
  if (isPrivateCall(channel)) {
    return channel.voiceUsers.filter((user) => user.id !== selfId).size;
  }
  if (GUILD_VOICE_TYPES.has(channel.type)) {
    return channel.members.filter((member) => member.id !== selfId && !member.user?.bot).size;
  }
  return null;
}
