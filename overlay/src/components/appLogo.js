/** Fork-owned: the app's logo as this device shows it, light or dark (src/shared/utils/darkIcon.js). */
import { computed } from 'vue';

import { isDarkIcon } from '../shared/utils/darkIcon';

const light = new URL('../../images/VRCX.png', import.meta.url).href;
const dark = new URL('../../images/VRCX_dark.png', import.meta.url).href;

export const appLogo = computed(() => (isDarkIcon.value ? dark : light));
