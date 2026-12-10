import { Redirect } from 'expo-router';
import { getTodayDateString } from '@forkful/core/utils/dateHelpers';

// /log means today, as on the web.
export default function LogIndex() {
  return <Redirect href={`/log/${getTodayDateString()}`} />;
}
