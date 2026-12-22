import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { resetApiClient } from '@forkful/core/lib/api/client';

import { ProfileAvatar } from '@/components/ProfileAvatar';

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;
const fetchMock = jest.fn();
const alertSpy = jest.spyOn(Alert, 'alert');

const picked = { canceled: false, assets: [{ uri: 'file:///photo.jpg', mimeType: 'image/jpeg', fileName: 'photo.jpg' }] };

function uploads() {
  return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  alertSpy.mockImplementation(() => undefined);
});

describe('ProfileAvatar', () => {
  it('shows the initial of the username until an image is set', async () => {
    await render(<ProfileAvatar userId="7" username="maya" avatarUrl={null} />);
    expect(screen.getByText('M')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change profile photo' })).toBeTruthy();
  });

  it('shows the image when avatarUrl is set', async () => {
    await render(<ProfileAvatar userId="7" username="maya" avatarUrl="https://blob.test/a.png" />);
    expect(screen.queryByText('M')).toBeNull();
    expect(screen.getByLabelText('Profile photo of maya')).toBeTruthy();
  });

  it('a cancelled picker changes nothing: no upload, no error, still the initial', async () => {
    launch.mockResolvedValue({ canceled: true, assets: null });
    await render(<ProfileAvatar userId="7" username="maya" avatarUrl={null} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change profile photo' }));
    await waitFor(() => expect(launch).toHaveBeenCalled());
    expect(uploads()).toHaveLength(0);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen.getByText('M')).toBeTruthy();
  });

  it('uploads the picked image as multipart to the avatar route and shows the new image', async () => {
    launch.mockResolvedValue(picked);
    let finish: (r: unknown) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await render(<ProfileAvatar userId="7" username="maya" avatarUrl={null} />);
    // Not awaited: the press handler stays pending until the upload finishes, which this test controls.
    void fireEvent.press(screen.getByRole('button', { name: 'Change profile photo' }));
    expect(await screen.findByLabelText('Uploading profile photo')).toBeTruthy();
    const [url, init] = uploads()[0];
    expect(url).toBe('/api/users/7/avatar');
    expect(init.body).toBeInstanceOf(FormData);
    finish({ ok: true, status: 200, json: async () => ({ url: 'https://blob.test/new.jpg' }) });
    expect(await screen.findByLabelText('Profile photo of maya')).toBeTruthy();
    expect(screen.queryByLabelText('Uploading profile photo')).toBeNull();
  });

  it('shows the server message in an alert when the upload fails and keeps the old avatar', async () => {
    launch.mockResolvedValue(picked);
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'File must be under 2MB' }) });
    await render(<ProfileAvatar userId="7" username="maya" avatarUrl={null} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change profile photo' }));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith("Couldn't update your photo", 'File must be under 2MB'));
    expect(screen.getByText('M')).toBeTruthy();
  });
});
