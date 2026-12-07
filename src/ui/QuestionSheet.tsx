import React from 'react';
import { ScrollView, Text } from 'react-native';
import type { Question } from '../sheets';
import { makeStyles, space, useTheme } from '../theme';
import ActionSheet from './ActionSheet';

type Props = {
  question: Question | null;
  visible: boolean;
  onAccept: () => void;
  onClose: () => void;
  onClosed?: () => void;
};

// Question (ou simple message) posée dans une feuille de l'app plutôt que dans
// une alerte native : celle-ci resterait visible par-dessus l'écran
// verrouillé, avec des noms de fichiers.
export default function QuestionSheet({ question, visible, onAccept, onClose, onClosed }: Props) {
  const { type } = useTheme();
  const styles = useStyles();
  const accept = question?.accept;
  return (
    <ActionSheet
      testID="question"
      visible={visible}
      title={question?.title}
      actions={accept ? [{ ...accept, onPress: onAccept }] : []}
      cancelLabel={question?.cancelLabel ?? (accept ? 'Annuler' : 'OK')}
      onClose={onClose}
      onClosed={onClosed}
    >
      {/* Un long message (liste de fichiers) défile : les réponses restent
          visibles. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
        <Text style={[type.body, styles.message]} testID="question-message">
          {question?.message}
        </Text>
      </ScrollView>
    </ActionSheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  scroll: { maxHeight: 240 },
  content: { paddingHorizontal: space.md, paddingBottom: space.md },
  message: { color: colors.inkSoft },
}));
