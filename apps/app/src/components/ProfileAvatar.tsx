import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { errorMessageFor } from '@forkful/core/lib/api/errors';
import { apiUploadAvatar } from '@forkful/core/lib/api/users';

type Props = { userId: string; username: string; avatarUrl: string | null | undefined };

const EXT_BY_TYPE: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp' };

/** Circle avatar at the top of Profile: tap to pick a photo from the library and upload it (same rules as web: the server's). */
export function ProfileAvatar({ userId, username, avatarUrl }: Props) {
  const [url, setUrl] = useState(avatarUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);

  // Follow a later prop change (e.g. a profile refetch), but never replace the avatar mid-upload.
  useEffect(() => {
    if (!uploadingRef.current) setUrl(avatarUrl ?? null);
  }, [avatarUrl]);

  const change = async () => {
    if (uploading) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    // A cancelled picker changes nothing and shows no error.
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset) return;
    const type = asset.mimeType ?? 'image/jpeg';
    uploadingRef.current = true;
    setUploading(true);
    try {
      const { url: next } = await apiUploadAvatar(userId, { uri: asset.uri, name: asset.fileName ?? `avatar.${EXT_BY_TYPE[type] ?? 'jpg'}`, type });
      setUrl(next);
    } catch (err) {
      Alert.alert("Couldn't update your photo", errorMessageFor(err, 'Upload failed'));
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  return (
    <View className="mb-4 items-start">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Change profile photo"
        accessibilityState={{ busy: uploading, disabled: uploading }}
        onPress={change}
        className="h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-fork-border bg-fork-accent-solid"
      >
        {url
          ? <Image accessibilityLabel={`Profile photo of ${username}`} source={{ uri: url }} className="h-24 w-24" />
          : <Text maxFontSizeMultiplier={1} className="text-4xl font-bold text-fork-on-solid">{username.charAt(0).toUpperCase()}</Text>}
        {uploading ? (
          <View accessible accessibilityLabel="Uploading photo" accessibilityState={{ busy: true }} className="absolute inset-0 items-center justify-center bg-fork-bg/70">
            <ActivityIndicator />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
